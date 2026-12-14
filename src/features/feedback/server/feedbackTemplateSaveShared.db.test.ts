import { afterEach, beforeEach, describe, expect, it } from "vitest"
import db, { type Study } from "db"
import {
  createFeedbackTemplateInTransaction,
  updateFeedbackTemplateInTransaction,
} from "./feedbackTemplateSaveShared"
import {
  EMAIL,
  RT,
  SCORE,
  approveSnapshot,
  createCodebook,
  createResearcherWithStudy,
  deleteFixtures,
  readFlags,
} from "@/src/features/studies/server/setupEvaluation.fixtures"

const PREFIX = "template-save-db-test"

const content = (...names: string[]) => names.map((name) => `{{ var:${name} }}`).join(" ")

describe("saving a feedback template", () => {
  let study: Study
  let uploadId: number

  const create = (...names: string[]) =>
    db.$transaction((tx) =>
      createFeedbackTemplateInTransaction(tx, {
        studyId: study.id,
        content: content(...names),
        requiredVariableNames: names,
      })
    )

  const update = (id: number, ...names: string[]) =>
    db.$transaction((tx) =>
      updateFeedbackTemplateInTransaction(tx, {
        id,
        studyId: study.id,
        content: content(...names),
        requiredVariableNames: names,
      })
    )

  const stamp = async () =>
    (await db.feedbackTemplate.findUniqueOrThrow({ where: { studyId: study.id } }))
      .reviewedSnapshotId

  beforeEach(async () => {
    ;({ study, uploadId } = await createResearcherWithStudy(PREFIX))
  })

  afterEach(async () => {
    await deleteFixtures(PREFIX)
  })

  describe("after the codebook has been reviewed", () => {
    let snapshotId: number

    beforeEach(async () => {
      snapshotId = await approveSnapshot(uploadId, [SCORE, RT, EMAIL])
      await createCodebook(study.id, {
        reviewedSnapshotId: snapshotId,
        entries: [SCORE, RT, { ...EMAIL, personalData: true }],
      })
    })

    it("stamps the template and completes step 6", async () => {
      await create("score", "task.rt")

      expect(await stamp()).toBe(snapshotId)
      expect(await readFlags(uploadId)).toMatchObject({
        step5Completed: true,
        step6Completed: true,
      })
    })

    it("keeps step 6 open when the template uses a variable that is personal data", async () => {
      await create("score", "email")

      expect(await stamp()).toBe(snapshotId)
      expect((await readFlags(uploadId)).step6Completed).toBe(false)
    })

    it("keeps step 6 open when the template uses a variable the extraction does not have", async () => {
      await create("score", "never.extracted")

      expect((await readFlags(uploadId)).step6Completed).toBe(false)
    })

    it("completes step 6 once an invalid template is fixed", async () => {
      const template = await create("score", "email")
      expect((await readFlags(uploadId)).step6Completed).toBe(false)

      await update(template.id, "score")

      expect((await readFlags(uploadId)).step6Completed).toBe(true)
    })

    it("stamps an old template again when the researcher saves it after a re-approval", async () => {
      const template = await create("score")
      const reapproved = await approveSnapshot(uploadId, [SCORE, RT, EMAIL])
      expect(await stamp()).toBe(snapshotId)

      await update(template.id, "score")

      expect(await stamp()).toBe(reapproved)
    })
  })

  it("does not complete step 6 for a template saved before the codebook was reviewed", async () => {
    const snapshotId = await approveSnapshot(uploadId, [SCORE])

    await create("score")

    // The template is stamped, but it uses a variable nobody has described yet.
    expect(await stamp()).toBe(snapshotId)
    expect(await readFlags(uploadId)).toMatchObject({
      step5Completed: false,
      step6Completed: false,
    })
  })

  it("leaves a template saved without an approved extraction unreviewed", async () => {
    await create("score")

    expect(await stamp()).toBeNull()
    expect((await readFlags(uploadId)).step6Completed).toBe(false)
  })

  it("saves a template for a study that has no upload at all", async () => {
    await db.jatosStudyUpload.deleteMany({ where: { studyId: study.id } })

    await expect(create("score")).resolves.toMatchObject({ content: "{{ var:score }}" })
    expect(await stamp()).toBeNull()
  })
})
