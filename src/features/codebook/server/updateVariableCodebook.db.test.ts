import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import db, { type Study, type User } from "db"

const mocks = vi.hoisted(() => ({ getBlitzContext: vi.fn() }))
vi.mock("@/src/app/blitz-server", () => ({ getBlitzContext: mocks.getBlitzContext }))
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }))

import {
  updateVariableCodebookRsc,
  type UpdateVariableCodebookInput,
} from "./updateVariableCodebook"
import {
  EMAIL,
  RT,
  SCORE,
  approveSnapshot,
  createResearcherWithStudy,
  createTemplate,
  deleteFixtures,
  readFlags,
  type FixtureVariable,
} from "@/src/features/studies/server/setupEvaluation.fixtures"

const PREFIX = "update-codebook-db-test"

const described = (
  variable: FixtureVariable,
  overrides: Partial<{ description: string | null; personalData: boolean }> = {}
) => ({
  variableKey: variable.variableKey,
  variableName: variable.dslKey.split(".").pop()!,
  dslKey: variable.dslKey,
  description: `${variable.dslKey} description`,
  personalData: false,
  ...overrides,
})

describe("updateVariableCodebookRsc", () => {
  let researcher: User
  let study: Study
  let uploadId: number
  let snapshotId: number

  const save = (
    input: Partial<UpdateVariableCodebookInput> & Pick<UpdateVariableCodebookInput, "variables">
  ) => updateVariableCodebookRsc({ studyId: study.id, groups: [], ...input })

  beforeEach(async () => {
    ;({ researcher, study, uploadId } = await createResearcherWithStudy(PREFIX))
    snapshotId = await approveSnapshot(uploadId, [SCORE, RT, EMAIL])
    mocks.getBlitzContext.mockResolvedValue({
      session: { userId: researcher.id, role: researcher.roles[0], $authorize: vi.fn() },
    })
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await deleteFixtures(PREFIX)
  })

  it("stamps the codebook with the approved snapshot and completes step 5", async () => {
    const result = await save({ variables: [SCORE, RT, EMAIL].map((v) => described(v)) })

    expect(result.issues.map((issue) => issue.code)).toEqual(["feedback.not_reviewed"])
    expect(
      (await db.codebook.findUniqueOrThrow({ where: { studyId: study.id } })).reviewedSnapshotId
    ).toBe(snapshotId)
    expect(await readFlags(uploadId)).toMatchObject({ step5Completed: true, step6Completed: false })
  })

  it("still stamps the save but keeps step 5 open while a description is blank", async () => {
    const result = await save({
      variables: [described(SCORE), described(RT, { description: "  " }), described(EMAIL)],
    })

    expect(
      result.issues.find((issue) => issue.code === "codebook.missing_descriptions")?.variableNames
    ).toEqual(["task.rt"])
    expect(
      (await db.codebook.findUniqueOrThrow({ where: { studyId: study.id } })).reviewedSnapshotId
    ).toBe(snapshotId)
    expect((await readFlags(uploadId)).step5Completed).toBe(false)
  })

  it("keeps step 5 open for variables the save leaves out", async () => {
    const result = await save({ variables: [described(SCORE)] })

    expect(
      result.issues.find((issue) => issue.code === "codebook.uncovered_variables")?.variableNames
    ).toEqual(["email", "task.rt"])
    expect((await readFlags(uploadId)).step5Completed).toBe(false)
  })

  it("accepts a group description in place of per-variable descriptions", async () => {
    await save({
      variables: [described(SCORE), described(RT, { description: null }), described(EMAIL)],
      groups: [{ groupKey: "task", description: "task measures" }],
    })

    expect((await readFlags(uploadId)).step5Completed).toBe(true)
  })

  describe("with a feedback template that is already reviewed", () => {
    beforeEach(async () => {
      await createTemplate(study.id, { reviewedSnapshotId: snapshotId, names: ["score", "email"] })
    })

    it("completes both steps once the codebook covers what the template uses", async () => {
      const result = await save({ variables: [SCORE, RT, EMAIL].map((v) => described(v)) })

      expect(result.issues).toEqual([])
      expect(result.feedbackPersonalDataConflict).toBe(false)
      expect(await readFlags(uploadId)).toMatchObject({
        step5Completed: true,
        step6Completed: true,
      })
    })

    it("pauses step 6 when a variable the template uses is flagged as personal data", async () => {
      const result = await save({
        variables: [described(SCORE), described(RT), described(EMAIL, { personalData: true })],
      })

      expect(result.feedbackPersonalDataConflict).toBe(true)
      expect(result.issues.map((issue) => issue.code)).toEqual(["feedback.personal_data"])
      expect(await readFlags(uploadId)).toMatchObject({
        step5Completed: true,
        step6Completed: false,
      })
    })

    it("restores step 6 when the flag is removed again, without saving the template", async () => {
      await save({
        variables: [described(SCORE), described(RT), described(EMAIL, { personalData: true })],
      })
      expect((await readFlags(uploadId)).step6Completed).toBe(false)

      const result = await save({ variables: [SCORE, RT, EMAIL].map((v) => described(v)) })

      expect(result.feedbackPersonalDataConflict).toBe(false)
      expect((await readFlags(uploadId)).step6Completed).toBe(true)
    })

    it("does not mind personal data in a variable the template does not use", async () => {
      const result = await save({
        variables: [described(SCORE), described(RT, { personalData: true }), described(EMAIL)],
      })

      expect(result.feedbackPersonalDataConflict).toBe(false)
      expect((await readFlags(uploadId)).step6Completed).toBe(true)
    })
  })

  describe("telling the researchers", () => {
    const notifications = () =>
      db.notificationRecipient.findMany({
        where: { userId: researcher.id, notification: { studyId: study.id } },
        include: { notification: true },
      })
    const allDescribed = () => [SCORE, RT, EMAIL].map((v) => described(v))

    beforeEach(async () => {
      await createTemplate(study.id, { reviewedSnapshotId: snapshotId, names: ["score", "email"] })
    })

    it("sends nothing for the save that completes the setup", async () => {
      await save({ variables: allDescribed() })

      expect((await readFlags(uploadId)).step5Completed).toBe(true)
      expect(await notifications()).toEqual([])
    })

    it("tells the researchers when a save pauses a study that was complete and live", async () => {
      await save({ variables: allDescribed() })
      expect(await notifications()).toEqual([])

      await save({
        variables: [described(SCORE), described(RT), described(EMAIL, { personalData: true })],
      })

      const [received] = await notifications()
      expect(received.notification.message).toContain("Step 6:")
      expect(received.notification.message).toContain("email")
      expect(received.notification.message).toContain("maintenance message")
    })

    it("sends nothing for a save that leaves a complete setup complete", async () => {
      await save({ variables: allDescribed() })
      await save({ variables: allDescribed() })

      expect(await notifications()).toEqual([])
    })

    it("sends nothing when the setup was already incomplete", async () => {
      await save({ variables: [described(SCORE)] }) // leaves variables uncovered
      await save({ variables: [described(SCORE), described(RT)] }) // still incomplete

      expect(await notifications()).toEqual([])
    })
  })

  it("refuses a save that was prepared against a snapshot that has since been replaced", async () => {
    const variables = [SCORE, RT, EMAIL].map((v) => described(v))
    // A re-approval lands after the researcher loaded the page but before the save arrives.
    const original = db.codebook.findUnique.bind(db.codebook)
    vi.spyOn(db.codebook, "findUnique").mockImplementationOnce(((args: never) =>
      approveSnapshot(uploadId, [SCORE, RT, EMAIL]).then(() => original(args))) as never)

    await expect(save({ variables })).rejects.toThrow(/changed while you were editing/i)

    const codebook = await db.codebook.findUnique({ where: { studyId: study.id } })
    expect(codebook?.reviewedSnapshotId ?? null).toBeNull()
    expect(await db.codebookEntry.count({ where: { codebook: { studyId: study.id } } })).toBe(0)
  })

  it("rejects variables that do not belong to the approved snapshot", async () => {
    await expect(
      save({ variables: [described({ variableKey: "$.unknown", dslKey: "unknown" })] })
    ).rejects.toThrow(/do not belong to this study/i)
  })

  it("throws when the study has no approved extraction", async () => {
    await db.jatosStudyUpload.update({
      where: { id: uploadId },
      data: { approvedExtractionId: null },
    })

    await expect(save({ variables: [described(SCORE)] })).rejects.toThrow(/no approved extraction/i)
  })
})
