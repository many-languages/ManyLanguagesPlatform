import { readFileSync } from "fs"
import { join } from "path"
import { afterEach, describe, expect, it } from "vitest"
import db from "db"
import {
  RT,
  SCORE,
  approveSnapshot,
  createCodebook,
  createResearcherWithStudy,
  createTemplate,
  createUpload,
  deleteFixtures,
} from "./setupEvaluation.fixtures"

const PREFIX = "review-stamps-backfill-db-test"

/** The backfill statements of the migration, run here exactly as written there. */
function backfillStatements(): string[] {
  const sql = readFileSync(
    join(process.cwd(), "db/migrations/20261123100000_setup_review_stamps/migration.sql"),
    "utf8"
  )
  const statements = sql.match(/UPDATE "public"\."(?:Codebook|FeedbackTemplate)"[\s\S]*?;/g)
  if (!statements || statements.length !== 2) {
    throw new Error("Expected the migration to backfill the codebook and the template")
  }
  return statements
}

async function runBackfill() {
  for (const statement of backfillStatements()) {
    await db.$executeRawUnsafe(statement)
  }
}

const stamps = async (studyId: number) => ({
  codebook: (await db.codebook.findUnique({ where: { studyId } }))?.reviewedSnapshotId ?? null,
  template:
    (await db.feedbackTemplate.findUnique({ where: { studyId } }))?.reviewedSnapshotId ?? null,
})

describe("backfill of the review stamps in the migration", () => {
  afterEach(async () => {
    await deleteFixtures(PREFIX)
  })

  it("stamps finished steps with the snapshot that is approved today", async () => {
    const { study, uploadId } = await createResearcherWithStudy(PREFIX)
    const snapshot = await approveSnapshot(uploadId, [SCORE, RT])
    await db.jatosStudyUpload.update({
      where: { id: uploadId },
      data: { step5Completed: true, step6Completed: true },
    })
    await createCodebook(study.id, { reviewedSnapshotId: null, entries: [SCORE, RT] })
    await createTemplate(study.id, { reviewedSnapshotId: null, names: ["score"] })

    await runBackfill()

    expect(await stamps(study.id)).toEqual({ codebook: snapshot, template: snapshot })
  })

  it("leaves a step that was not finished unstamped, so it stays not reviewed", async () => {
    const { study, uploadId } = await createResearcherWithStudy(PREFIX)
    await approveSnapshot(uploadId, [SCORE])
    await db.jatosStudyUpload.update({
      where: { id: uploadId },
      data: { step5Completed: true, step6Completed: false },
    })
    await createCodebook(study.id, { reviewedSnapshotId: null, entries: [SCORE] })
    await createTemplate(study.id, { reviewedSnapshotId: null, names: ["score"] })

    await runBackfill()

    const result = await stamps(study.id)
    expect(result.codebook).not.toBeNull()
    expect(result.template).toBeNull()
  })

  it("uses the latest upload, not an older one that also finished its steps", async () => {
    const { study, uploadId: first } = await createResearcherWithStudy(PREFIX)
    await approveSnapshot(first, [SCORE])
    await db.jatosStudyUpload.update({
      where: { id: first },
      data: { step5Completed: true, step6Completed: true },
    })
    const second = await createUpload(study.id)
    const latestSnapshot = await approveSnapshot(second.id, [SCORE])
    await db.jatosStudyUpload.update({
      where: { id: second.id },
      data: { step5Completed: true, step6Completed: true },
    })
    await createCodebook(study.id, { reviewedSnapshotId: null, entries: [SCORE] })
    await createTemplate(study.id, { reviewedSnapshotId: null, names: ["score"] })

    await runBackfill()

    expect(await stamps(study.id)).toEqual({ codebook: latestSnapshot, template: latestSnapshot })
  })

  it("leaves a study whose latest upload is not finished unstamped, even if an older one was", async () => {
    const { study, uploadId: first } = await createResearcherWithStudy(PREFIX)
    await approveSnapshot(first, [SCORE])
    await db.jatosStudyUpload.update({
      where: { id: first },
      data: { step5Completed: true, step6Completed: true },
    })
    await createUpload(study.id) // a changed build, nothing done on it yet
    await createCodebook(study.id, { reviewedSnapshotId: null, entries: [SCORE] })
    await createTemplate(study.id, { reviewedSnapshotId: null, names: ["score"] })

    await runBackfill()

    expect(await stamps(study.id)).toEqual({ codebook: null, template: null })
  })

  it("leaves a study without an approved extraction unstamped", async () => {
    const { study, uploadId } = await createResearcherWithStudy(PREFIX)
    await db.jatosStudyUpload.update({
      where: { id: uploadId },
      data: { step5Completed: true, step6Completed: true },
    })
    await createCodebook(study.id, { reviewedSnapshotId: null, entries: [SCORE] })

    await runBackfill()

    expect((await stamps(study.id)).codebook).toBeNull()
  })
})
