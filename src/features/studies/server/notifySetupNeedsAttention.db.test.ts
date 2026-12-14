import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import db, { type Study, type User } from "db"

const mocks = vi.hoisted(() => ({ getBlitzContext: vi.fn() }))
vi.mock("@/src/app/blitz-server", () => ({ getBlitzContext: mocks.getBlitzContext }))
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }))

import { notifySetupNeedsAttention } from "./notifySetupNeedsAttention"
import {
  EMAIL,
  SCORE,
  approveSnapshot,
  createCodebook,
  createResearcherWithStudy,
  createTemplate,
  deleteFixtures,
} from "./setupEvaluation.fixtures"

const PREFIX = "notify-setup-needs-attention-db-test"

describe("notifySetupNeedsAttention", () => {
  let researcher: User
  let coResearcher: User
  let study: Study
  let uploadId: number
  let snapshotId: number

  const notificationsFor = (userId: number) =>
    db.notificationRecipient.findMany({
      where: { userId, notification: { studyId: study.id } },
      include: { notification: true },
    })

  /** A finished, reviewed setup, the way it looks before something goes wrong. */
  const completeSetup = async () => {
    await createCodebook(study.id, {
      reviewedSnapshotId: snapshotId,
      entries: [SCORE, EMAIL],
    })
    await createTemplate(study.id, { reviewedSnapshotId: snapshotId, names: ["score"] })
    await db.jatosStudyUpload.update({
      where: { id: uploadId },
      data: { step5Completed: true, step6Completed: true },
    })
  }
  /** What a researcher's save does to a live study: the setup stops being complete. */
  const breakSetup = (data: { step5Completed?: boolean; step6Completed?: boolean }) =>
    db.jatosStudyUpload.update({ where: { id: uploadId }, data })

  beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    ;({ researcher, study, uploadId } = await createResearcherWithStudy(PREFIX))
    coResearcher = await db.user.create({
      data: { email: `${PREFIX}-co-${Date.now()}@example.com`, roles: ["RESEARCHER"] },
    })
    await db.studyResearcher.create({
      data: { studyId: study.id, userId: coResearcher.id, role: "COLLABORATOR" },
    })
    snapshotId = await approveSnapshot(uploadId, [SCORE, EMAIL])
    mocks.getBlitzContext.mockResolvedValue({
      session: { userId: researcher.id, role: researcher.roles[0], $authorize: vi.fn() },
    })
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await deleteFixtures(PREFIX)
  })

  it("tells every researcher of an open study when its setup stops being complete", async () => {
    await completeSetup()
    // A new variable appeared and the codebook was not extended: step 5 is no longer complete.
    await db.codebook.update({ where: { studyId: study.id }, data: { reviewedSnapshotId: null } })
    await breakSetup({ step5Completed: false })

    await notifySetupNeedsAttention(study.id, { wasComplete: true })

    for (const user of [researcher, coResearcher]) {
      const [received] = await notificationsFor(user.id)
      expect(received.notification.message).toContain(`${PREFIX} study`)
      expect(received.notification.message).toContain("Step 5:")
      expect(received.notification.message).toContain("New participants cannot join")
      expect(received.notification.routeData).toEqual({
        path: "/studies/[studyId]",
        params: { studyId: study.id },
      })
    }
  })

  it("says finished participants see a maintenance message when feedback is withheld", async () => {
    await completeSetup()
    await db.codebookEntry.updateMany({
      where: { variableKey: SCORE.variableKey, codebook: { studyId: study.id } },
      data: { personalData: true },
    })
    await breakSetup({ step6Completed: false })

    await notifySetupNeedsAttention(study.id, { wasComplete: true })

    const [received] = await notificationsFor(researcher.id)
    expect(received.notification.message).toContain("maintenance message")
    expect(received.notification.message).toContain("score")
  })

  it("does not mention a maintenance message while feedback is still served", async () => {
    await completeSetup()
    // Only waiting for the researcher to look at the template again: it is still shown.
    await db.feedbackTemplate.update({
      where: { studyId: study.id },
      data: { reviewedSnapshotId: null },
    })
    await breakSetup({ step6Completed: false })

    await notifySetupNeedsAttention(study.id, { wasComplete: true })

    const [received] = await notificationsFor(researcher.id)
    expect(received.notification.message).toContain("Step 6:")
    expect(received.notification.message).not.toContain("maintenance message")
  })

  it("stays quiet when setup was not complete before the change", async () => {
    await completeSetup()
    await breakSetup({ step5Completed: false })

    await notifySetupNeedsAttention(study.id, { wasComplete: false })

    expect(await notificationsFor(researcher.id)).toEqual([])
  })

  it("stays quiet when setup is still complete after the change", async () => {
    await completeSetup()

    await notifySetupNeedsAttention(study.id, { wasComplete: true })

    expect(await notificationsFor(researcher.id)).toEqual([])
  })

  it("stays quiet for a study that is not open for participants", async () => {
    await completeSetup()
    await db.codebook.update({ where: { studyId: study.id }, data: { reviewedSnapshotId: null } })
    await breakSetup({ step5Completed: false })
    await db.study.update({ where: { id: study.id }, data: { status: "CLOSED" } })

    await notifySetupNeedsAttention(study.id, { wasComplete: true })

    expect(await notificationsFor(researcher.id)).toEqual([])
  })

  it("stays quiet for an archived study", async () => {
    await completeSetup()
    await db.codebook.update({ where: { studyId: study.id }, data: { reviewedSnapshotId: null } })
    await breakSetup({ step5Completed: false })
    await db.study.update({ where: { id: study.id }, data: { archived: true } })

    await notifySetupNeedsAttention(study.id, { wasComplete: true })

    expect(await notificationsFor(researcher.id)).toEqual([])
  })

  it("never fails the save that caused it when the notification cannot be sent", async () => {
    await completeSetup()
    await db.codebook.update({ where: { studyId: study.id }, data: { reviewedSnapshotId: null } })
    await breakSetup({ step5Completed: false })
    // A session that cannot authorize makes sending throw.
    mocks.getBlitzContext.mockResolvedValue({ session: { userId: researcher.id } })

    await expect(
      notifySetupNeedsAttention(study.id, { wasComplete: true })
    ).resolves.toBeUndefined()

    expect(console.error).toHaveBeenCalled()
    expect(await notificationsFor(researcher.id)).toEqual([])
  })
})
