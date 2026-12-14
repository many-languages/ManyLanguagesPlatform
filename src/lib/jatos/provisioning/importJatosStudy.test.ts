import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import { importJatosStudyForResearcher } from "./importJatosStudy"
import JSZip from "jszip"
import { verifyResearcherStudyAccess } from "@/src/features/studies/index.server"

const mockUploadStudy = vi.fn()
const mockEnsureResearcherJatosMember = vi.fn()
const mockAddStudyMember = vi.fn()
const mockGetServiceAccountJatosUserId = vi.fn()
vi.mock("../client/uploadStudy", () => ({
  uploadStudy: (...args: unknown[]) => mockUploadStudy(...args),
}))
vi.mock("./ensureResearcherJatosMember", () => ({
  ensureResearcherJatosMember: (...args: unknown[]) => mockEnsureResearcherJatosMember(...args),
}))
vi.mock("../client/addStudyMember", () => ({
  addStudyMember: (...args: unknown[]) => mockAddStudyMember(...args),
}))
vi.mock("../serviceAccount", () => ({
  getServiceAccountJatosUserId: () => mockGetServiceAccountJatosUserId(),
}))
vi.mock("../getAdminToken", () => ({
  getAdminToken: () => "admin-token",
}))

vi.mock("@/src/features/studies", () => ({
  deriveStep1Completed: (study: { title?: string; description?: string }) =>
    Boolean(study?.title && study?.description),
}))
vi.mock("@/src/features/studies/index.server", () => ({
  verifyResearcherStudyAccess: vi.fn(),
}))

const mockTransaction = vi.fn()
const mockStudyFindUnique = vi.fn()
const mockStudyUpdate = vi.fn()
const mockUploadFindUnique = vi.fn()
const mockUploadUpdate = vi.fn()
const mockUploadFindFirst = vi.fn()
const mockUploadCreate = vi.fn()
const mockStudyResearcherFindMany = vi.fn()

vi.mock("db", () => ({
  default: {
    $transaction: (fn: (tx: unknown) => Promise<unknown>) => mockTransaction(fn),
    studyResearcher: {
      findMany: (...args: unknown[]) => mockStudyResearcherFindMany(...args),
    },
  },
}))

async function createTestJzipFile(): Promise<File> {
  const zip = new JSZip()
  zip.file("study.jas", JSON.stringify({ version: 3, data: { uuid: "test-uuid-123" } }))
  zip.file("manifest.json", "{}")
  const arrayBuffer = await zip.generateAsync({ type: "arraybuffer" })
  const blob = new Blob([arrayBuffer], { type: "application/zip" })
  Object.defineProperty(blob, "name", { value: "study.jzip", writable: false })
  return blob as unknown as File
}

describe("importJatosStudyForResearcher", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    vi.mocked(verifyResearcherStudyAccess).mockResolvedValue(undefined)
    mockUploadStudy.mockResolvedValue({
      id: 100,
      uuid: "jatos-uuid-456",
      title: "Imported Study",
    })
    mockGetServiceAccountJatosUserId.mockResolvedValue(50)
    mockEnsureResearcherJatosMember.mockResolvedValue(undefined)
    mockAddStudyMember.mockResolvedValue(undefined)

    mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => {
      const tx = {
        study: {
          findUnique: mockStudyFindUnique,
          update: mockStudyUpdate,
        },
        jatosStudyUpload: {
          findUnique: mockUploadFindUnique,
          update: mockUploadUpdate,
          findFirst: mockUploadFindFirst,
          create: mockUploadCreate,
        },
      }
      return fn(tx)
    })

    mockStudyFindUnique.mockResolvedValue({
      title: "My Study",
      description: "Description",
    })
    mockUploadFindUnique.mockResolvedValue(null)
    mockUploadFindFirst.mockResolvedValue(null)
    mockUploadCreate.mockResolvedValue({ id: 1 })
    mockStudyUpdate.mockResolvedValue(undefined)
    mockStudyResearcherFindMany.mockResolvedValue([{ userId: 42 }])
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it("orchestrates full import flow and returns result", async () => {
    const file = await createTestJzipFile()

    const result = await importJatosStudyForResearcher({
      file,
      studyId: 1,
      userId: 42,
      jatosWorkerType: "SINGLE",
    })

    expect(verifyResearcherStudyAccess).toHaveBeenCalledWith(1, 42)
    expect(mockUploadStudy).toHaveBeenCalledWith(
      file,
      expect.objectContaining({ token: expect.any(String) })
    )
    expect(result).toEqual({
      jatosStudyId: 100,
      jatosStudyUUID: "jatos-uuid-456",
      jatosFileName: "study.jzip",
      buildHash: expect.any(String),
      hashAlgorithm: "sha256",
      studyExists: true,
      uploadedStudyTitle: "Imported Study",
      latestUpload: { id: 1 },
    })
    expect(mockEnsureResearcherJatosMember).toHaveBeenCalledWith(42, 100)
    expect(mockAddStudyMember).toHaveBeenCalledWith(
      { studyId: 100, userId: 50 },
      expect.objectContaining({ token: expect.any(String) })
    )
  })

  it("throws when researcher has no study access", async () => {
    vi
      .mocked(verifyResearcherStudyAccess)
      .mockRejectedValueOnce(new Error("You are not authorized to access this study.")) as any
    const file = await createTestJzipFile()

    await expect(
      importJatosStudyForResearcher({
        file,
        studyId: 1,
        userId: 999,
        jatosWorkerType: "SINGLE",
      })
    ).rejects.toThrow("You are not authorized to access this study.")

    expect(mockUploadStudy).not.toHaveBeenCalled()
  })

  it("propagates uploadStudy failure", async () => {
    mockUploadStudy.mockRejectedValueOnce(new Error("JATOS upload failed"))
    const file = await createTestJzipFile()

    await expect(
      importJatosStudyForResearcher({
        file,
        studyId: 1,
        userId: 42,
        jatosWorkerType: "SINGLE",
      })
    ).rejects.toThrow("JATOS upload failed")
  })

  it("skips addStudyMember when service account not provisioned", async () => {
    mockGetServiceAccountJatosUserId.mockResolvedValueOnce(null)
    const file = await createTestJzipFile()

    await importJatosStudyForResearcher({
      file,
      studyId: 1,
      userId: 42,
      jatosWorkerType: "SINGLE",
    })

    expect(mockAddStudyMember).not.toHaveBeenCalled()
  })

  describe("which upload row an import lands on", () => {
    async function importAndGetBuildHash() {
      const file = await createTestJzipFile()
      const first = await importJatosStudyForResearcher({
        file,
        studyId: 1,
        userId: 42,
        jatosWorkerType: "MULTIPLE",
      })
      vi.clearAllMocks()
      mockUploadCreate.mockResolvedValue({ id: 99 })
      mockUploadUpdate.mockResolvedValue({ id: 5 })
      return { file, buildHash: first.buildHash }
    }

    it("updates the latest upload in place when it holds the same build", async () => {
      const { file, buildHash } = await importAndGetBuildHash()
      mockUploadFindFirst.mockResolvedValue({ id: 5, versionNumber: 2, buildHash })

      const result = await importJatosStudyForResearcher({
        file,
        studyId: 1,
        userId: 42,
        jatosWorkerType: "MULTIPLE",
      })

      expect(mockUploadCreate).not.toHaveBeenCalled()
      expect(mockUploadUpdate).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 5 },
          data: expect.objectContaining({
            jatosStudyId: 100,
            jatosFileName: "study.jzip",
            jatosWorkerType: "MULTIPLE",
          }),
        })
      )
      expect(result.latestUpload).toEqual({ id: 5 })
    })

    it("does not touch the setup progress of the upload it reuses", async () => {
      const { file, buildHash } = await importAndGetBuildHash()
      mockUploadFindFirst.mockResolvedValue({ id: 5, versionNumber: 2, buildHash })

      await importJatosStudyForResearcher({
        file,
        studyId: 1,
        userId: 42,
        jatosWorkerType: "MULTIPLE",
      })

      const data = mockUploadUpdate.mock.calls[0][0].data as Record<string, unknown>
      expect(Object.keys(data).filter((key) => /^step[2-6]Completed$/.test(key))).toEqual([])
      expect(data).not.toHaveProperty("approvedExtractionId")
    })

    it("creates the next upload when the build differs from the latest", async () => {
      const { file } = await importAndGetBuildHash()
      mockUploadFindFirst.mockResolvedValue({ id: 5, versionNumber: 2, buildHash: "another-build" })

      const result = await importJatosStudyForResearcher({
        file,
        studyId: 1,
        userId: 42,
        jatosWorkerType: "MULTIPLE",
      })

      expect(mockUploadUpdate).not.toHaveBeenCalled()
      expect(mockUploadCreate).toHaveBeenCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({ studyId: 1, versionNumber: 3 }),
        })
      )
      expect(result.latestUpload).toEqual({ id: 99 })
    })

    it("treats going back to an older build as a new upload, not a reuse of the old row", async () => {
      // Uploads so far: A (v1), then B (v2). The researcher now imports A again.
      const { file } = await importAndGetBuildHash()
      mockUploadFindFirst.mockResolvedValue({ id: 6, versionNumber: 2, buildHash: "build-B" })

      const result = await importJatosStudyForResearcher({
        file,
        studyId: 1,
        userId: 42,
        jatosWorkerType: "MULTIPLE",
      })

      // The old row for build A is never looked up by hash and never updated, so it cannot
      // keep describing the study while JATOS runs different content.
      expect(mockUploadFindUnique).not.toHaveBeenCalled()
      expect(mockUploadUpdate).not.toHaveBeenCalled()
      expect(mockUploadCreate).toHaveBeenCalledWith(
        expect.objectContaining({ data: expect.objectContaining({ versionNumber: 3 }) })
      )
      expect(result.latestUpload).toEqual({ id: 99 })
    })
  })
})
