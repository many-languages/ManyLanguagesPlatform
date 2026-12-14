import { afterEach, beforeEach, describe, expect, it } from "vitest"
import db, { type Study } from "db"
import {
  carryReviewStampsForward,
  evaluateStudySetup,
  recomputeSetupFlags,
} from "./setupEvaluation"
import {
  EMAIL,
  RT,
  SCORE,
  approveSnapshot,
  createCodebook,
  createResearcherWithStudy,
  createTemplate,
  createUpload,
  deleteFixtures,
  readFlags,
} from "./setupEvaluation.fixtures"

const PREFIX = "setup-evaluation-db-test"

const recompute = (studyId: number) => db.$transaction((tx) => recomputeSetupFlags(tx, studyId))

describe("setup evaluation against the database", () => {
  let study: Study
  let uploadId: number

  beforeEach(async () => {
    ;({ study, uploadId } = await createResearcherWithStudy(PREFIX))
  })

  afterEach(async () => {
    await deleteFixtures(PREFIX)
  })

  describe("evaluateStudySetup", () => {
    it("reports a missing extraction for a study that has not approved one", async () => {
      const result = await evaluateStudySetup(study.id)
      expect(result.uploadId).toBe(uploadId)
      expect(result.issues.map((issue) => issue.code)).toEqual(["extraction.missing"])
    })

    it("reports a study without any upload", async () => {
      await db.jatosStudyUpload.deleteMany({ where: { studyId: study.id } })
      const result = await evaluateStudySetup(study.id)
      expect(result.uploadId).toBeNull()
      expect(result.issues.map((issue) => issue.code)).toEqual(["extraction.missing"])
    })

    it("only looks at the latest upload", async () => {
      const first = await approveSnapshot(uploadId, [SCORE])
      await createCodebook(study.id, { reviewedSnapshotId: first, entries: [SCORE] })
      await createTemplate(study.id, { reviewedSnapshotId: first, names: ["score"] })
      expect((await evaluateStudySetup(study.id)).issues).toEqual([])

      // A changed build arrives: the new upload has no approved extraction yet.
      const second = await createUpload(study.id)
      const result = await evaluateStudySetup(study.id)
      expect(result.uploadId).toBe(second.id)
      // Nothing is approved for the new build, so what the template uses cannot be resolved.
      expect(result.issues.map((issue) => issue.code)).toEqual([
        "extraction.missing",
        "feedback.missing_variables",
      ])
    })

    it("treats everything reviewed for an earlier upload as not reviewed for a new one", async () => {
      const first = await approveSnapshot(uploadId, [SCORE])
      await createCodebook(study.id, { reviewedSnapshotId: first, entries: [SCORE] })
      await createTemplate(study.id, { reviewedSnapshotId: first, names: ["score"] })

      // The changed build keeps the same variable keys, so only the stamps can tell it apart.
      const second = await createUpload(study.id)
      await approveSnapshot(second.id, [SCORE])

      const result = await evaluateStudySetup(study.id)
      expect(result.issues.map((issue) => issue.code).sort()).toEqual([
        "codebook.not_reviewed",
        "feedback.not_reviewed",
      ])
      expect(result.step5Completed).toBe(false)
      expect(result.step6Completed).toBe(false)
    })
  })

  describe("recomputeSetupFlags", () => {
    it("returns null and writes nothing when the study has no upload", async () => {
      await db.jatosStudyUpload.deleteMany({ where: { studyId: study.id } })
      await expect(recompute(study.id)).resolves.toBeNull()
    })

    it("completes steps 5 and 6 when everything is reviewed, without touching steps 1 to 4", async () => {
      const snapshot = await approveSnapshot(uploadId, [SCORE, RT])
      await createCodebook(study.id, { reviewedSnapshotId: snapshot, entries: [SCORE, RT] })
      await createTemplate(study.id, { reviewedSnapshotId: snapshot, names: ["score"] })
      const before = await readFlags(uploadId)

      const result = await recompute(study.id)

      expect(result?.issues).toEqual([])
      expect(await readFlags(uploadId)).toEqual({
        ...before,
        step5Completed: true,
        step6Completed: true,
      })
    })

    it("clears a flag that was true when the artifact stops being valid", async () => {
      const snapshot = await approveSnapshot(uploadId, [SCORE, EMAIL])
      await createCodebook(study.id, { reviewedSnapshotId: snapshot, entries: [SCORE, EMAIL] })
      await createTemplate(study.id, { reviewedSnapshotId: snapshot, names: ["score", "email"] })
      await recompute(study.id)
      expect(await readFlags(uploadId)).toMatchObject({
        step5Completed: true,
        step6Completed: true,
      })

      // The researcher flags a variable the feedback uses as personal data.
      await db.codebookEntry.updateMany({
        where: { variableKey: EMAIL.variableKey, codebook: { studyId: study.id } },
        data: { personalData: true },
      })
      const result = await recompute(study.id)

      expect(result?.issues.map((issue) => issue.code)).toEqual(["feedback.personal_data"])
      expect(await readFlags(uploadId)).toMatchObject({
        step5Completed: true,
        step6Completed: false,
      })
    })

    it("restores a flag once the problem is gone, with no new save of the template", async () => {
      const snapshot = await approveSnapshot(uploadId, [SCORE, EMAIL])
      await createCodebook(study.id, {
        reviewedSnapshotId: snapshot,
        entries: [SCORE, { ...EMAIL, personalData: true }],
      })
      await createTemplate(study.id, { reviewedSnapshotId: snapshot, names: ["score", "email"] })
      await recompute(study.id)
      expect((await readFlags(uploadId)).step6Completed).toBe(false)

      await db.codebookEntry.updateMany({
        where: { variableKey: EMAIL.variableKey, codebook: { studyId: study.id } },
        data: { personalData: false },
      })
      await recompute(study.id)

      expect((await readFlags(uploadId)).step6Completed).toBe(true)
    })

    it("clears true flags on a new upload whose artifacts were reviewed for an earlier build", async () => {
      const first = await approveSnapshot(uploadId, [SCORE])
      await createCodebook(study.id, { reviewedSnapshotId: first, entries: [SCORE] })
      await createTemplate(study.id, { reviewedSnapshotId: first, names: ["score"] })

      // A changed build with the same variable keys. Its flags are wrongly true, as they would be
      // if they had been copied over from the earlier upload.
      const second = await createUpload(study.id)
      await approveSnapshot(second.id, [SCORE])
      await db.jatosStudyUpload.update({
        where: { id: second.id },
        data: { step5Completed: true, step6Completed: true },
      })

      const result = await recompute(study.id)

      expect(result).toMatchObject({ step5Completed: false, step6Completed: false })
      expect(await readFlags(second.id)).toMatchObject({
        step5Completed: false,
        step6Completed: false,
      })
    })

    it("is idempotent", async () => {
      const snapshot = await approveSnapshot(uploadId, [SCORE])
      await createCodebook(study.id, { reviewedSnapshotId: snapshot, entries: [SCORE] })
      await createTemplate(study.id, { reviewedSnapshotId: snapshot, names: ["score"] })

      await recompute(study.id)
      const once = await readFlags(uploadId)
      await recompute(study.id)

      expect(await readFlags(uploadId)).toEqual(once)
    })

    it("evaluates a concurrent recompute only after the other change has committed", async () => {
      const snapshot = await approveSnapshot(uploadId, [SCORE, EMAIL])
      await createCodebook(study.id, { reviewedSnapshotId: snapshot, entries: [SCORE, EMAIL] })
      await createTemplate(study.id, { reviewedSnapshotId: snapshot, names: ["score", "email"] })
      await recompute(study.id)
      expect((await readFlags(uploadId)).step6Completed).toBe(true)

      let release!: () => void
      const gate = new Promise<void>((resolve) => (release = resolve))
      let firstHoldsLock = false

      // One researcher flags `email` as personal data and has not committed yet.
      const first = db.$transaction(async (tx) => {
        await tx.codebookEntry.updateMany({
          where: { variableKey: EMAIL.variableKey, codebook: { studyId: study.id } },
          data: { personalData: true },
        })
        await recomputeSetupFlags(tx, study.id)
        firstHoldsLock = true
        await gate
      })
      await waitFor(() => firstHoldsLock)

      // Meanwhile another researcher saves something that also recomputes the flags. Reading the
      // old state here would compute step 6 as complete and then overwrite the first result.
      const second = db.$transaction((tx) => recomputeSetupFlags(tx, study.id))
      await new Promise((resolve) => setTimeout(resolve, 300))

      release()
      await Promise.all([first, second])

      expect(await readFlags(uploadId)).toMatchObject({
        step5Completed: true,
        step6Completed: false,
      })
    })
  })

  describe("carryReviewStampsForward", () => {
    const carry = (previous: number | null, next: number) =>
      db.$transaction((tx) =>
        carryReviewStampsForward(tx, {
          studyId: study.id,
          previousSnapshotId: previous,
          nextSnapshotId: next,
        })
      )

    const stamps = async () => ({
      codebook: (await db.codebook.findUnique({ where: { studyId: study.id } }))
        ?.reviewedSnapshotId,
      template: (await db.feedbackTemplate.findUnique({ where: { studyId: study.id } }))
        ?.reviewedSnapshotId,
    })

    it("moves reviewed stamps to a new snapshot with the same variables", async () => {
      const previous = await approveSnapshot(uploadId, [SCORE, RT])
      await createCodebook(study.id, { reviewedSnapshotId: previous, entries: [SCORE, RT] })
      await createTemplate(study.id, { reviewedSnapshotId: previous, names: ["score"] })
      // More pilot runs: a different snapshot with exactly the same variables.
      const next = await approveSnapshot(uploadId, [RT, SCORE])

      await expect(carry(previous, next)).resolves.toBe(true)

      expect(await stamps()).toEqual({ codebook: next, template: next })
    })

    it("leaves the stamps behind when a variable was added", async () => {
      const previous = await approveSnapshot(uploadId, [SCORE])
      await createCodebook(study.id, { reviewedSnapshotId: previous, entries: [SCORE] })
      await createTemplate(study.id, { reviewedSnapshotId: previous, names: ["score"] })
      const next = await approveSnapshot(uploadId, [SCORE, EMAIL])

      await expect(carry(previous, next)).resolves.toBe(false)

      expect(await stamps()).toEqual({ codebook: previous, template: previous })
    })

    it("leaves the stamps behind when a variable was removed", async () => {
      const previous = await approveSnapshot(uploadId, [SCORE, EMAIL])
      await createCodebook(study.id, { reviewedSnapshotId: previous, entries: [SCORE, EMAIL] })
      const next = await approveSnapshot(uploadId, [SCORE])

      await expect(carry(previous, next)).resolves.toBe(false)

      expect((await stamps()).codebook).toBe(previous)
    })

    it("leaves the stamps behind when a variable changed type", async () => {
      const previous = await approveSnapshot(uploadId, [SCORE])
      await createCodebook(study.id, { reviewedSnapshotId: previous, entries: [SCORE] })
      const next = await approveSnapshot(uploadId, [{ ...SCORE, type: "string" }])

      await expect(carry(previous, next)).resolves.toBe(false)

      expect((await stamps()).codebook).toBe(previous)
    })

    it("only moves a stamp that pointed at the previous snapshot", async () => {
      const older = await approveSnapshot(uploadId, [SCORE])
      const previous = await approveSnapshot(uploadId, [SCORE])
      // The codebook is current, the template is still on a snapshot from before.
      await createCodebook(study.id, { reviewedSnapshotId: previous, entries: [SCORE] })
      await createTemplate(study.id, { reviewedSnapshotId: older, names: ["score"] })
      const next = await approveSnapshot(uploadId, [SCORE])

      await carry(previous, next)

      expect(await stamps()).toEqual({ codebook: next, template: older })
    })

    it("does nothing for a first approval or an unchanged snapshot", async () => {
      const snapshot = await approveSnapshot(uploadId, [SCORE])
      await createCodebook(study.id, { reviewedSnapshotId: null, entries: [SCORE] })

      await expect(carry(null, snapshot)).resolves.toBe(false)
      await expect(carry(snapshot, snapshot)).resolves.toBe(false)

      expect((await stamps()).codebook).toBeNull()
    })

    it("never changes another study's stamps", async () => {
      const previous = await approveSnapshot(uploadId, [SCORE])
      const { study: other, uploadId: otherUploadId } = await createResearcherWithStudy(PREFIX)
      const otherSnapshot = await approveSnapshot(otherUploadId, [SCORE])
      await createCodebook(other.id, { reviewedSnapshotId: otherSnapshot, entries: [SCORE] })
      const next = await approveSnapshot(uploadId, [SCORE])

      await carry(previous, next)

      const untouched = await db.codebook.findUnique({ where: { studyId: other.id } })
      expect(untouched?.reviewedSnapshotId).toBe(otherSnapshot)
    })
  })
})

async function waitFor(condition: () => boolean, timeoutMs = 3000) {
  const started = Date.now()
  while (!condition()) {
    if (Date.now() - started > timeoutMs) throw new Error("condition not met in time")
    await new Promise((resolve) => setTimeout(resolve, 10))
  }
}
