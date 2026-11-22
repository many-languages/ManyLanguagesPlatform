/**
 * jatosAccessService — seam-line tests.
 *
 * Focus: access enforcement, token broker integration, best-effort fallback,
 * critical throws, no real JATOS network calls.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import {
  getResultsMetadataForResearcher,
  getResultsMetadataForResearcherDashboard,
  getResultsMetadataForParticipantDashboard,
  checkParticipantCompletionForParticipant,
  getParticipantFeedback,
  createPersonalStudyCodeForParticipant,
  createPersonalStudyCodeForResearcher,
  getEnrichedResultsForResearcher,
  downloadAllResultsForResearcher,
  getStartedRunCodesForResearcher,
  checkParticipantRunStartedForParticipant,
  checkStudyParticipantResponsePresence,
} from "./jatosAccessService"
import * as tokenBrokerModule from "./tokenBroker"
import * as getResultsMetadataModule from "./client/getResultsMetadata"
import * as getResultsDataModule from "./client/getResultsData"
import * as fetchStudyCodesModule from "./client/fetchStudyCodes"
import * as getStudyLogModule from "./client/getStudyLog"
import * as parseJatosZipModule from "./parsers/parseJatosZip"
import * as matchJatosDataToMetadataModule from "./utils/matchJatosDataToMetadata"
import * as generateJatosRunUrlModule from "./utils/generateJatosRunUrl"
import * as loggerModule from "./logger"

// --- DB mocks ---
const mockStudyResearcherFindFirst = vi.fn()
const mockStudyResearcherFindMany = vi.fn()
const mockParticipantStudyFindUnique = vi.fn()
const mockParticipantStudyFindMany = vi.fn()
const mockJatosStudyUploadFindFirst = vi.fn()
const mockStudyFindUnique = vi.fn()
const mockStudyFindFirst = vi.fn()
const mockStudyFindMany = vi.fn()

function arrayBufferFromString(value: string): ArrayBuffer {
  const buffer = Buffer.from(value)
  const arrayBuffer = new ArrayBuffer(buffer.byteLength)
  new Uint8Array(arrayBuffer).set(buffer)
  return arrayBuffer
}

vi.mock("db", async () => {
  const { Prisma } = await import("@prisma/client")
  return {
    Prisma,
    default: {
      studyResearcher: {
        findFirst: (...args: unknown[]) => mockStudyResearcherFindFirst(...args),
        findMany: (...args: unknown[]) => mockStudyResearcherFindMany(...args),
      },
      participantStudy: {
        findUnique: (...args: unknown[]) => mockParticipantStudyFindUnique(...args),
        findMany: (...args: unknown[]) => mockParticipantStudyFindMany(...args),
      },
      jatosStudyUpload: {
        findFirst: (...args: unknown[]) => mockJatosStudyUploadFindFirst(...args),
      },
      study: {
        findUnique: (...args: unknown[]) => mockStudyFindUnique(...args),
        findFirst: (...args: unknown[]) => mockStudyFindFirst(...args),
        findMany: (...args: unknown[]) => mockStudyFindMany(...args),
      },
    },
  }
})

const SAMPLE_METADATA = {
  data: [
    {
      studyId: 1,
      studyUuid: "uuid-1",
      studyTitle: "Test Study",
      studyResults: [
        {
          id: 101,
          comment: "participant-1",
          studyState: "FINISHED",
          componentResults: [{ path: "/foo", data: { size: 0 } }],
        },
      ],
    },
  ],
}

const SAMPLE_ENRICHED = [
  {
    id: 101,
    comment: "participant-1",
    componentResults: [{ path: "/foo", dataContent: null, data: { size: 0 } }],
  },
]

describe("jatosAccessService", () => {
  beforeEach(() => {
    vi.resetAllMocks()
    mockStudyResearcherFindFirst.mockResolvedValue({ id: 1 })
    mockStudyResearcherFindMany.mockResolvedValue([
      { userId: 42, role: "PI", createdAt: new Date("2024-01-01") },
    ])
    mockParticipantStudyFindUnique.mockResolvedValue({ id: 55, pseudonym: "participant-1" })
    mockParticipantStudyFindMany.mockResolvedValue([
      {
        study: {
          jatosStudyUploads: [{ jatosStudyId: 1 }],
        },
      },
    ])
    mockJatosStudyUploadFindFirst.mockResolvedValue({ jatosStudyId: 1 })
    mockStudyFindUnique.mockResolvedValue({ jatosStudyUUID: "uuid-1" })
    mockStudyFindFirst.mockResolvedValue({ id: 10 })
    mockStudyFindMany.mockResolvedValue([{ jatosStudyUUID: "uuid-1" }])
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  describe("1. researcher flow", () => {
    it("enforces access check, calls token broker, and getResultsMetadata with token", async () => {
      const getTokenSpy = vi
        .spyOn(tokenBrokerModule, "getTokenForResearcher")
        .mockResolvedValue("researcher-token-xyz")
      const getMetadataSpy = vi
        .spyOn(getResultsMetadataModule, "getResultsMetadata")
        .mockResolvedValue(SAMPLE_METADATA as never)

      const result = await getResultsMetadataForResearcher({
        studyId: 10,
        userId: 42,
      })

      expect(mockStudyResearcherFindFirst).toHaveBeenCalledWith({
        where: { studyId: 10, userId: 42 },
      })
      expect(getTokenSpy).toHaveBeenCalledWith(42)
      expect(getMetadataSpy).toHaveBeenCalledWith(
        expect.objectContaining({ studyIds: expect.any(Array) }),
        { token: "researcher-token-xyz" }
      )
      expect(result).toEqual(SAMPLE_METADATA)
    })
  })

  describe("2. participant flow", () => {
    it("enforces participant access, calls getTokenForStudyService, and getResultsMetadata", async () => {
      const getTokenSpy = vi
        .spyOn(tokenBrokerModule, "getTokenForStudyService")
        .mockResolvedValue("service-token-abc")
      const getMetadataSpy = vi
        .spyOn(getResultsMetadataModule, "getResultsMetadata")
        .mockResolvedValue(SAMPLE_METADATA as never)

      const result = await checkParticipantCompletionForParticipant({
        studyId: 10,
        pseudonym: "participant-1",
        jatosStudyId: 1,
        userId: 100,
      })

      expect(mockParticipantStudyFindUnique).toHaveBeenCalledWith({
        where: { userId_studyId: { userId: 100, studyId: 10 } },
        select: { id: true, pseudonym: true },
      })
      expect(getTokenSpy).toHaveBeenCalledWith(1)
      expect(getMetadataSpy).toHaveBeenCalledWith({ studyIds: [1] }, { token: "service-token-abc" })
      expect(result).toEqual({ success: true, completed: true })
    })
  })

  describe("2b. participant completion ignores unfinished runs", () => {
    it("reports not completed when the only result is unfinished", async () => {
      vi.spyOn(tokenBrokerModule, "getTokenForStudyService").mockResolvedValue("service-token")
      vi.spyOn(getResultsMetadataModule, "getResultsMetadata").mockResolvedValue({
        data: [
          {
            studyId: 1,
            studyUuid: "uuid-1",
            studyTitle: "Test Study",
            studyResults: [
              {
                id: 102,
                comment: "participant-1",
                studyState: "DATA_RETRIEVED",
                endDate: null,
                componentResults: [],
              },
            ],
          },
        ],
      } as never)

      const result = await checkParticipantCompletionForParticipant({
        studyId: 10,
        pseudonym: "participant-1",
        jatosStudyId: 1,
        userId: 100,
      })

      expect(result).toEqual({ success: true, completed: false })
    })
  })

  describe("3. best-effort dashboard flow", () => {
    it("returns null and logs when getResultsMetadataForResearcherDashboard fails", async () => {
      vi.spyOn(tokenBrokerModule, "getTokenForResearcher").mockResolvedValue("token")
      vi.spyOn(getResultsMetadataModule, "getResultsMetadata").mockRejectedValue(
        new Error("JATOS unreachable")
      )
      const logSpy = vi.spyOn(loggerModule, "logJatosError").mockImplementation(() => {})

      const result = await getResultsMetadataForResearcherDashboard({
        studyId: 10,
        userId: 42,
        studyUuids: ["uuid-1"],
      })

      expect(result).toBeNull()
      expect(logSpy).toHaveBeenCalledWith(
        "[getResultsMetadataForResearcherDashboard] JATOS metadata fetch failed",
        expect.objectContaining({
          operation: "getResultsMetadataForResearcherDashboard",
          studyId: 10,
          userId: 42,
          error: expect.any(Error),
        })
      )
    })

    it("returns null for getResultsMetadataForParticipantDashboard on failure", async () => {
      vi.spyOn(tokenBrokerModule, "getTokenForStudyService").mockRejectedValue(
        new Error("Service account not provisioned")
      )
      const logSpy = vi.spyOn(loggerModule, "logJatosError").mockImplementation(() => {})

      const result = await getResultsMetadataForParticipantDashboard({
        userId: 100,
        jatosStudyIds: [1],
      })

      expect(result).toBeNull()
      expect(logSpy).toHaveBeenCalledWith(
        "[getResultsMetadataForParticipantDashboard] JATOS metadata fetch failed",
        expect.objectContaining({
          operation: "getResultsMetadataForParticipantDashboard",
          userId: 100,
          error: expect.any(Error),
        })
      )
    })
  })

  describe("4. access-denied flow", () => {
    it("throws when researcher is not authorized", async () => {
      mockStudyResearcherFindFirst.mockResolvedValueOnce(null)

      await expect(getResultsMetadataForResearcher({ studyId: 10, userId: 999 })).rejects.toThrow(
        "You are not authorized to access this study."
      )
    })

    it("returns error when participant not found or pseudonym mismatch", async () => {
      mockParticipantStudyFindUnique.mockResolvedValueOnce(null)

      const result = await checkParticipantCompletionForParticipant({
        studyId: 10,
        pseudonym: "participant-1",
        jatosStudyId: 1,
        userId: 100,
      })

      expect(result.success).toBe(false)
      expect(result.error).toBeDefined()
    })

    it("returns an error before token resolution when participant JATOS study is mismatched", async () => {
      mockJatosStudyUploadFindFirst.mockResolvedValueOnce(null)
      const getTokenSpy = vi.spyOn(tokenBrokerModule, "getTokenForStudyService")

      const result = await checkParticipantCompletionForParticipant({
        studyId: 10,
        pseudonym: "participant-1",
        jatosStudyId: 999,
        userId: 100,
      })

      expect(result.success).toBe(false)
      expect(getTokenSpy).not.toHaveBeenCalled()
    })

    it("rejects participant study-code creation before JATOS side effects when participantStudyId is mismatched", async () => {
      const fetchCodesSpy = vi.spyOn(fetchStudyCodesModule, "fetchStudyCodes")

      await expect(
        createPersonalStudyCodeForParticipant({
          studyId: 10,
          userId: 100,
          jatosStudyId: 1,
          participantStudyId: 999,
          type: "ps",
          comment: "participant-1",
          onSave: vi.fn().mockResolvedValue(undefined),
        })
      ).rejects.toThrow("Participant record does not match authenticated study membership")

      expect(fetchCodesSpy).not.toHaveBeenCalled()
    })

    it("rejects researcher result reads before JATOS calls when jatosStudyId is mismatched", async () => {
      mockJatosStudyUploadFindFirst.mockResolvedValueOnce(null)
      const getTokenSpy = vi.spyOn(tokenBrokerModule, "getTokenForResearcher")
      const getMetadataSpy = vi.spyOn(getResultsMetadataModule, "getResultsMetadata")

      await expect(
        getEnrichedResultsForResearcher({
          studyId: 10,
          userId: 42,
          jatosStudyId: 999,
        })
      ).rejects.toThrow("JATOS study does not belong to this app study.")

      expect(getTokenSpy).not.toHaveBeenCalled()
      expect(getMetadataSpy).not.toHaveBeenCalled()
    })
  })

  describe("5. result-enrichment flow", () => {
    it("calls token broker, getResultsMetadata, getResultsData, parseJatosZip, matchJatosDataToMetadata", async () => {
      vi.spyOn(tokenBrokerModule, "getTokenForStudyService").mockResolvedValue("service-token")
      vi.spyOn(getResultsMetadataModule, "getResultsMetadata").mockResolvedValueOnce(
        SAMPLE_METADATA as never
      )
      vi.spyOn(getResultsDataModule, "getResultsData").mockResolvedValueOnce({
        success: true,
        data: arrayBufferFromString("zip"),
        contentType: "application/zip",
      })
      vi.spyOn(parseJatosZipModule, "parseJatosZip").mockResolvedValue([
        { filename: "foo", content: "" },
      ])
      vi.spyOn(matchJatosDataToMetadataModule, "matchJatosDataToMetadata").mockReturnValue(
        SAMPLE_ENRICHED as never
      )

      const result = await getParticipantFeedback({
        studyId: 10,
        pseudonym: "participant-1",
        jatosStudyId: 1,
        userId: 100,
        templateContent: "Hello {{ var:foo }}",
        variableKeysAllowlist: [],
      })

      expect(result.kind).toBe("loaded")
      if (result.kind !== "loaded") throw new Error("expected loaded")
      expect(result.enrichedResult).toBeDefined()
      expect(result.aggregatedAcrossStats).toBeUndefined()
      expect(getResultsDataModule.getResultsData).toHaveBeenCalledWith(expect.any(Object), {
        token: "service-token",
      })
    })
  })

  describe("6. createPersonalStudyCodeForParticipant", () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    const EXPECTED_RUN_URL = "https://jatos.example/publix/ps-abc123"

    beforeEach(() => {
      vi.spyOn(generateJatosRunUrlModule, "generateJatosRunUrl").mockReturnValue(EXPECTED_RUN_URL)
    })

    it("enforces participant access check and uses researcher token path", async () => {
      const getTokenSpy = vi
        .spyOn(tokenBrokerModule, "getTokenForResearcher")
        .mockResolvedValue("researcher-token")
      const fetchCodesSpy = vi
        .spyOn(fetchStudyCodesModule, "fetchStudyCodes")
        .mockResolvedValue(["ps-abc123"])

      await createPersonalStudyCodeForParticipant({
        studyId: 10,
        userId: 100,
        jatosStudyId: 5,
        type: "ps",
        comment: "participant-1",
        onSave,
      })

      expect(mockParticipantStudyFindUnique).toHaveBeenCalledWith({
        where: { userId_studyId: { userId: 100, studyId: 10 } },
        select: { id: true, pseudonym: true },
      })
      expect(mockStudyResearcherFindMany).toHaveBeenCalledWith({
        where: { studyId: 10 },
        orderBy: [{ createdAt: "asc" }, { userId: "asc" }],
        take: 20,
        select: { userId: true, role: true, createdAt: true },
      })
      expect(getTokenSpy).toHaveBeenCalledWith(42)
      expect(fetchCodesSpy).toHaveBeenCalledWith(
        { studyId: 5, type: "ps", amount: 1, comment: "participant-1" },
        { token: "researcher-token" }
      )
    })

    it("calls fetchStudyCodes with expected params including batchId when provided", async () => {
      mockParticipantStudyFindUnique.mockResolvedValueOnce({ id: 56, pseudonym: "participant-2" })
      vi.spyOn(tokenBrokerModule, "getTokenForResearcher").mockResolvedValue("researcher-token")
      const fetchCodesSpy = vi
        .spyOn(fetchStudyCodesModule, "fetchStudyCodes")
        .mockResolvedValue(["ps-xyz"])

      await createPersonalStudyCodeForParticipant({
        studyId: 10,
        userId: 100,
        jatosStudyId: 5,
        jatosBatchId: 99,
        type: "pm",
        comment: "participant-2",
        onSave,
      })

      expect(fetchCodesSpy).toHaveBeenCalledWith(
        { studyId: 5, type: "pm", amount: 1, batchId: 99, comment: "participant-2" },
        { token: "researcher-token" }
      )
    })

    it("throws when study has no researchers", async () => {
      mockStudyResearcherFindMany.mockResolvedValueOnce([])

      await expect(
        createPersonalStudyCodeForParticipant({
          studyId: 10,
          userId: 100,
          jatosStudyId: 5,
          type: "ps",
          comment: "participant-1",
          onSave,
        })
      ).rejects.toThrow("Study has no researchers; cannot create participant study code.")

      expect(onSave).not.toHaveBeenCalled()
    })

    it("throws when fetchStudyCodes returns empty list", async () => {
      vi.spyOn(tokenBrokerModule, "getTokenForResearcher").mockResolvedValue("researcher-token")
      vi.spyOn(fetchStudyCodesModule, "fetchStudyCodes").mockResolvedValue([])

      await expect(
        createPersonalStudyCodeForParticipant({
          studyId: 10,
          userId: 100,
          jatosStudyId: 5,
          type: "ps",
          comment: "participant-1",
          onSave,
        })
      ).rejects.toThrow("No study code found")

      expect(onSave).not.toHaveBeenCalled()
    })

    it("calls onSave with generated run URL and returns it", async () => {
      vi.spyOn(tokenBrokerModule, "getTokenForResearcher").mockResolvedValue("researcher-token")
      vi.spyOn(fetchStudyCodesModule, "fetchStudyCodes").mockResolvedValue(["ps-abc123"])

      const result = await createPersonalStudyCodeForParticipant({
        studyId: 10,
        userId: 100,
        jatosStudyId: 5,
        type: "ps",
        comment: "participant-1",
        onSave,
      })

      expect(onSave).toHaveBeenCalledTimes(1)
      expect(onSave).toHaveBeenCalledWith(EXPECTED_RUN_URL)
      expect(result).toBe(EXPECTED_RUN_URL)
    })
  })

  describe("6b. policy boundary: read path uses viewer token, write path uses researcher token", () => {
    it("getParticipantFeedback calls getTokenForStudyService and never getTokenForResearcher", async () => {
      const getStudyServiceSpy = vi
        .spyOn(tokenBrokerModule, "getTokenForStudyService")
        .mockResolvedValue("service-token")
      const getResearcherSpy = vi
        .spyOn(tokenBrokerModule, "getTokenForResearcher")
        .mockResolvedValue("researcher-token")
      vi.spyOn(getResultsMetadataModule, "getResultsMetadata").mockResolvedValueOnce(
        SAMPLE_METADATA as never
      )
      vi.spyOn(getResultsDataModule, "getResultsData").mockResolvedValueOnce({
        success: true,
        data: arrayBufferFromString("zip"),
        contentType: "application/zip",
      })
      vi.spyOn(parseJatosZipModule, "parseJatosZip").mockResolvedValue([
        { filename: "foo", content: "" },
      ])
      vi.spyOn(matchJatosDataToMetadataModule, "matchJatosDataToMetadata").mockReturnValue(
        SAMPLE_ENRICHED as never
      )

      await getParticipantFeedback({
        studyId: 10,
        pseudonym: "participant-1",
        jatosStudyId: 1,
        userId: 100,
        templateContent: "Hello",
        variableKeysAllowlist: [],
      })

      expect(getStudyServiceSpy).toHaveBeenCalledWith(1)
      expect(getResearcherSpy).not.toHaveBeenCalled()
    })

    it("createPersonalStudyCodeForParticipant calls getEligibleResearcherForStudy + getTokenForResearcher and never getTokenForStudyService", async () => {
      const getStudyServiceSpy = vi
        .spyOn(tokenBrokerModule, "getTokenForStudyService")
        .mockResolvedValue("service-token")
      const getResearcherSpy = vi
        .spyOn(tokenBrokerModule, "getTokenForResearcher")
        .mockResolvedValue("researcher-token")
      vi.spyOn(generateJatosRunUrlModule, "generateJatosRunUrl").mockReturnValue(
        "https://jatos.example/publix/ps-abc123"
      )
      vi.spyOn(fetchStudyCodesModule, "fetchStudyCodes").mockResolvedValue(["ps-abc123"])

      await createPersonalStudyCodeForParticipant({
        studyId: 10,
        userId: 100,
        jatosStudyId: 5,
        type: "ps",
        comment: "participant-1",
        onSave: vi.fn().mockResolvedValue(undefined),
      })

      expect(mockStudyResearcherFindMany).toHaveBeenCalledWith(
        expect.objectContaining({ where: { studyId: 10 } })
      )
      expect(getResearcherSpy).toHaveBeenCalledWith(42)
      expect(getStudyServiceSpy).not.toHaveBeenCalled()
    })
  })

  describe("7. createPersonalStudyCodeForResearcher", () => {
    const onSave = vi.fn().mockResolvedValue(undefined)
    const EXPECTED_RUN_URL = "https://jatos.example/publix/ps-researcher-code"

    beforeEach(() => {
      vi.spyOn(generateJatosRunUrlModule, "generateJatosRunUrl").mockReturnValue(EXPECTED_RUN_URL)
    })

    it("enforces researcher access check and uses researcher token path", async () => {
      const getTokenSpy = vi
        .spyOn(tokenBrokerModule, "getTokenForResearcher")
        .mockResolvedValue("researcher-token")
      const fetchCodesSpy = vi
        .spyOn(fetchStudyCodesModule, "fetchStudyCodes")
        .mockResolvedValue(["ps-researcher-code"])

      await createPersonalStudyCodeForResearcher({
        studyId: 10,
        userId: 42,
        jatosStudyId: 5,
        type: "ps",
        comment: "pilot-test",
        onSave,
      })

      expect(mockStudyResearcherFindFirst).toHaveBeenCalledWith({
        where: { studyId: 10, userId: 42 },
      })
      expect(getTokenSpy).toHaveBeenCalledWith(42)
      expect(fetchCodesSpy).toHaveBeenCalledWith(
        { studyId: 5, type: "ps", amount: 1, comment: "pilot-test" },
        { token: "researcher-token" }
      )
    })

    it("throws when fetchStudyCodes returns empty list", async () => {
      vi.spyOn(tokenBrokerModule, "getTokenForResearcher").mockResolvedValue("researcher-token")
      vi.spyOn(fetchStudyCodesModule, "fetchStudyCodes").mockResolvedValue([])

      await expect(
        createPersonalStudyCodeForResearcher({
          studyId: 10,
          userId: 42,
          jatosStudyId: 5,
          type: "ps",
          comment: "pilot",
          onSave,
        })
      ).rejects.toThrow("No study code found")

      expect(onSave).not.toHaveBeenCalled()
    })

    it("calls onSave with generated run URL and returns it", async () => {
      vi.spyOn(tokenBrokerModule, "getTokenForResearcher").mockResolvedValue("researcher-token")
      vi.spyOn(fetchStudyCodesModule, "fetchStudyCodes").mockResolvedValue(["ps-researcher-code"])

      const result = await createPersonalStudyCodeForResearcher({
        studyId: 10,
        userId: 42,
        jatosStudyId: 5,
        type: "ps",
        comment: "pilot",
        onSave,
      })

      expect(onSave).toHaveBeenCalledTimes(1)
      expect(onSave).toHaveBeenCalledWith(EXPECTED_RUN_URL)
      expect(result).toBe(EXPECTED_RUN_URL)
    })
  })

  describe("8. downloadAllResultsForResearcher", () => {
    it("enforces researcher access check", async () => {
      vi.spyOn(tokenBrokerModule, "getTokenForResearcher").mockResolvedValue("researcher-token")
      mockJatosStudyUploadFindFirst.mockResolvedValue({ jatosStudyId: 7 })
      mockStudyFindUnique.mockResolvedValue({ jatosStudyUUID: "uuid-7" })
      vi.spyOn(getResultsDataModule, "getResultsData").mockResolvedValue({
        success: true,
        data: arrayBufferFromString("zip-content"),
        contentType: "application/zip",
      })

      await downloadAllResultsForResearcher({ studyId: 10, userId: 42 })

      expect(mockStudyResearcherFindFirst).toHaveBeenCalledWith({
        where: { studyId: 10, userId: 42 },
      })
      expect(tokenBrokerModule.getTokenForResearcher).toHaveBeenCalledWith(42)
    })

    it("throws when study has no JATOS ID (missing upload or UUID)", async () => {
      vi.spyOn(tokenBrokerModule, "getTokenForResearcher").mockResolvedValue("researcher-token")
      mockJatosStudyUploadFindFirst.mockResolvedValue(null)

      await expect(downloadAllResultsForResearcher({ studyId: 10, userId: 42 })).rejects.toThrow(
        "Study does not have JATOS ID"
      )
    })

    it("returns expected payload when getResultsData succeeds", async () => {
      vi.spyOn(tokenBrokerModule, "getTokenForResearcher").mockResolvedValue("researcher-token")
      mockJatosStudyUploadFindFirst.mockResolvedValue({ jatosStudyId: 7 })
      mockStudyFindUnique.mockResolvedValue({ jatosStudyUUID: "uuid-7" })
      vi.spyOn(getResultsDataModule, "getResultsData").mockResolvedValue({
        success: true,
        data: arrayBufferFromString("zip-content"),
        contentType: "application/zip",
      })

      const result = await downloadAllResultsForResearcher({ studyId: 10, userId: 42 })

      expect(result).toEqual({
        filename: "study_7_results.zip",
        mimeType: "application/zip",
        base64: Buffer.from("zip-content").toString("base64"),
      })
    })

    it("throws when getResultsData returns success: false", async () => {
      vi.spyOn(tokenBrokerModule, "getTokenForResearcher").mockResolvedValue("researcher-token")
      mockJatosStudyUploadFindFirst.mockResolvedValue({ jatosStudyId: 7 })
      mockStudyFindUnique.mockResolvedValue({ jatosStudyUUID: "uuid-7" })
      vi.spyOn(getResultsDataModule, "getResultsData").mockResolvedValue({
        success: false,
      } as never)

      await expect(downloadAllResultsForResearcher({ studyId: 10, userId: 42 })).rejects.toThrow(
        "Failed to fetch results from JATOS"
      )
    })
  })

  describe("study run starts (study log)", () => {
    const START_LOG = {
      entries: [
        { msg: "Started study run with Personal Single worker", studyCode: "started-code" },
        { msg: "Exported results (files and/or data)" },
      ],
      truncated: false,
    }

    it("researcher: checks access, uses the researcher token and returns started codes", async () => {
      const getTokenSpy = vi
        .spyOn(tokenBrokerModule, "getTokenForResearcher")
        .mockResolvedValue("researcher-token")
      const logSpy = vi.spyOn(getStudyLogModule, "getStudyLog").mockResolvedValue(START_LOG)

      const codes = await getStartedRunCodesForResearcher({
        studyId: 10,
        userId: 42,
        jatosStudyId: 1,
      })

      expect(mockStudyResearcherFindFirst).toHaveBeenCalled()
      expect(getTokenSpy).toHaveBeenCalledWith(42)
      expect(logSpy).toHaveBeenCalledWith({ studyId: 1 }, { token: "researcher-token" })
      expect([...codes]).toEqual(["started-code"])
    })

    it("researcher: rejects before any JATOS call when not authorized", async () => {
      mockStudyResearcherFindFirst.mockResolvedValueOnce(null)
      const logSpy = vi.spyOn(getStudyLogModule, "getStudyLog")

      await expect(
        getStartedRunCodesForResearcher({ studyId: 10, userId: 999, jatosStudyId: 1 })
      ).rejects.toThrow("You are not authorized to access this study.")
      expect(logSpy).not.toHaveBeenCalled()
    })

    it("participant: started when the stored link's code is in the log", async () => {
      mockParticipantStudyFindUnique.mockResolvedValue({
        id: 55,
        pseudonym: "participant-1",
        jatosRunUrl: "https://jatos.test/publix/started-code",
      })
      const getTokenSpy = vi
        .spyOn(tokenBrokerModule, "getTokenForStudyService")
        .mockResolvedValue("service-token")
      const logSpy = vi.spyOn(getStudyLogModule, "getStudyLog").mockResolvedValue(START_LOG)

      const result = await checkParticipantRunStartedForParticipant({
        studyId: 10,
        pseudonym: "participant-1",
        jatosStudyId: 1,
        userId: 100,
      })

      expect(getTokenSpy).toHaveBeenCalledWith(1)
      expect(logSpy).toHaveBeenCalledWith({ studyId: 1 }, { token: "service-token" })
      expect(result).toEqual({ success: true, started: true })
    })

    it("participant: not started when the stored link's code is not in the log", async () => {
      mockParticipantStudyFindUnique.mockResolvedValue({
        id: 55,
        pseudonym: "participant-1",
        jatosRunUrl: "https://jatos.test/publix/other-code",
      })
      vi.spyOn(tokenBrokerModule, "getTokenForStudyService").mockResolvedValue("service-token")
      vi.spyOn(getStudyLogModule, "getStudyLog").mockResolvedValue(START_LOG)

      const result = await checkParticipantRunStartedForParticipant({
        studyId: 10,
        pseudonym: "participant-1",
        jatosStudyId: 1,
        userId: 100,
      })

      expect(result).toEqual({ success: true, started: false })
    })

    it("participant: skips the log when no run link is stored", async () => {
      mockParticipantStudyFindUnique.mockResolvedValue({
        id: 55,
        pseudonym: "participant-1",
        jatosRunUrl: null,
      })
      vi.spyOn(tokenBrokerModule, "getTokenForStudyService").mockResolvedValue("service-token")
      const logSpy = vi.spyOn(getStudyLogModule, "getStudyLog")

      const result = await checkParticipantRunStartedForParticipant({
        studyId: 10,
        pseudonym: "participant-1",
        jatosStudyId: 1,
        userId: 100,
      })

      expect(result).toEqual({ success: true, started: false })
      expect(logSpy).not.toHaveBeenCalled()
    })

    it("participant: returns an error without touching JATOS when access is denied", async () => {
      mockParticipantStudyFindUnique.mockResolvedValueOnce(null)
      const logSpy = vi.spyOn(getStudyLogModule, "getStudyLog")

      const result = await checkParticipantRunStartedForParticipant({
        studyId: 10,
        pseudonym: "participant-1",
        jatosStudyId: 1,
        userId: 100,
      })

      expect(result.success).toBe(false)
      expect(result.started).toBe(false)
      expect(logSpy).not.toHaveBeenCalled()
    })

    it("participant: reports failure (not 'not started') when the log cannot be read", async () => {
      mockParticipantStudyFindUnique.mockResolvedValue({
        id: 55,
        pseudonym: "participant-1",
        jatosRunUrl: "https://jatos.test/publix/started-code",
      })
      vi.spyOn(tokenBrokerModule, "getTokenForStudyService").mockResolvedValue("service-token")
      vi.spyOn(getStudyLogModule, "getStudyLog").mockRejectedValue(new Error("JATOS down"))
      vi.spyOn(console, "error").mockImplementation(() => {})

      const result = await checkParticipantRunStartedForParticipant({
        studyId: 10,
        pseudonym: "participant-1",
        jatosStudyId: 1,
        userId: 100,
      })

      expect(result.success).toBe(false)
      expect(result.started).toBe(false)
      expect(result.error).toBeDefined()
    })

    describe("checkStudyParticipantResponsePresence", () => {
      const EMPTY_METADATA = {
        data: [{ studyId: 1, studyUuid: "uuid-1", studyTitle: "Test", studyResults: [] }],
      }

      beforeEach(() => {
        vi.spyOn(tokenBrokerModule, "getTokenForStudyService").mockResolvedValue("service-token")
      })

      it("is true without reading the log when metadata already has a participant response", async () => {
        vi.spyOn(getResultsMetadataModule, "getResultsMetadata").mockResolvedValue(
          SAMPLE_METADATA as never
        )
        const logSpy = vi.spyOn(getStudyLogModule, "getStudyLog")

        await expect(checkStudyParticipantResponsePresence({ studyId: 10 })).resolves.toBe(true)
        expect(logSpy).not.toHaveBeenCalled()
      })

      it("is true when a participant started their link but metadata lists no result", async () => {
        vi.spyOn(getResultsMetadataModule, "getResultsMetadata").mockResolvedValue(
          EMPTY_METADATA as never
        )
        mockParticipantStudyFindMany.mockResolvedValue([
          { jatosRunUrl: "https://jatos.test/publix/started-code" },
        ])
        vi.spyOn(getStudyLogModule, "getStudyLog").mockResolvedValue(START_LOG)

        await expect(checkStudyParticipantResponsePresence({ studyId: 10 })).resolves.toBe(true)
      })

      it("is false and skips the log when no participant has a link", async () => {
        vi.spyOn(getResultsMetadataModule, "getResultsMetadata").mockResolvedValue(
          EMPTY_METADATA as never
        )
        mockParticipantStudyFindMany.mockResolvedValue([])
        const logSpy = vi.spyOn(getStudyLogModule, "getStudyLog")

        await expect(checkStudyParticipantResponsePresence({ studyId: 10 })).resolves.toBe(false)
        expect(logSpy).not.toHaveBeenCalled()
      })

      it("is false when no participant link appears in the log", async () => {
        vi.spyOn(getResultsMetadataModule, "getResultsMetadata").mockResolvedValue(
          EMPTY_METADATA as never
        )
        mockParticipantStudyFindMany.mockResolvedValue([
          { jatosRunUrl: "https://jatos.test/publix/not-started" },
        ])
        vi.spyOn(getStudyLogModule, "getStudyLog").mockResolvedValue(START_LOG)

        await expect(checkStudyParticipantResponsePresence({ studyId: 10 })).resolves.toBe(false)
      })

      it("fails closed when the log cannot be read", async () => {
        vi.spyOn(getResultsMetadataModule, "getResultsMetadata").mockResolvedValue(
          EMPTY_METADATA as never
        )
        mockParticipantStudyFindMany.mockResolvedValue([
          { jatosRunUrl: "https://jatos.test/publix/started-code" },
        ])
        vi.spyOn(getStudyLogModule, "getStudyLog").mockRejectedValue(new Error("JATOS down"))

        await expect(checkStudyParticipantResponsePresence({ studyId: 10 })).rejects.toThrow(
          "Could not verify participant responses"
        )
      })
    })
  })
})
