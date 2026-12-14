import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import db, { type Study, type User } from "db"

const mocks = vi.hoisted(() => ({ getBlitzContext: vi.fn() }))
vi.mock("@/src/app/blitz-server", () => ({ getBlitzContext: mocks.getBlitzContext }))
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }))

import { saveFeedbackTemplateAndNotify } from "./saveFeedbackTemplateAndNotify"
import {
  EMAIL,
  SCORE,
  approveSnapshot,
  createCodebook,
  createResearcherWithStudy,
  createTemplate,
  deleteFixtures,
  readFlags,
  unique,
} from "@/src/features/studies/server/setupEvaluation.fixtures"

const PREFIX = "save-template-notify-db-test"

describe("saveFeedbackTemplateAndNotify and a setup that was complete", () => {
  let researcher: User
  let study: Study
  let uploadId: number
  let templateId: number

  const save = (content: string) =>
    saveFeedbackTemplateAndNotify({
      studyId: study.id,
      content,
      initialTemplate: { id: templateId, content: "old" },
    })
  const notifications = () =>
    db.notificationRecipient.findMany({
      where: { userId: researcher.id, notification: { studyId: study.id } },
      include: { notification: true },
    })

  beforeEach(async () => {
    ;({ researcher, study, uploadId } = await createResearcherWithStudy(PREFIX))
    const snapshotId = await approveSnapshot(uploadId, [SCORE, EMAIL])
    await createCodebook(study.id, { reviewedSnapshotId: snapshotId, entries: [SCORE, EMAIL] })
    const template = await createTemplate(study.id, {
      reviewedSnapshotId: snapshotId,
      names: ["score"],
    })
    templateId = template.id
    await db.jatosStudyUpload.update({
      where: { id: uploadId },
      data: { step5Completed: true, step6Completed: true },
    })
    mocks.getBlitzContext.mockResolvedValue({
      session: { userId: researcher.id, role: researcher.roles[0], $authorize: vi.fn() },
    })
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await deleteFixtures(PREFIX)
  })

  it("sends nothing for a save that keeps the setup complete", async () => {
    await save("{{ var:score }} and {{ var:email }}")

    expect((await readFlags(uploadId)).step6Completed).toBe(true)
    expect(await notifications()).toEqual([])
  })

  it("tells the researchers when a save leaves the template using a variable that is gone", async () => {
    await save("{{ var:score }} {{ var:never.extracted }}")

    expect((await readFlags(uploadId)).step6Completed).toBe(false)
    const [received] = await notifications()
    expect(received.notification.message).toContain("Step 6:")
    expect(received.notification.message).toContain("never.extracted")
  })
})

describe("saveFeedbackTemplateAndNotify and a study with no template yet", () => {
  let researcher: User
  let admin: User
  let study: Study
  let uploadId: number

  // The page that sent the save has not refreshed yet, so it still claims there is no template.
  const saveAsFirstTemplate = (content: string) =>
    saveFeedbackTemplateAndNotify({ studyId: study.id, content, initialTemplate: null })
  const templates = () => db.feedbackTemplate.findMany({ where: { studyId: study.id } })
  const adminNotifications = () =>
    db.notificationRecipient.findMany({
      where: { userId: admin.id, notification: { studyId: study.id } },
    })

  beforeEach(async () => {
    ;({ researcher, study, uploadId } = await createResearcherWithStudy(`${PREFIX}-first`))
    admin = await db.user.create({
      data: { email: `${PREFIX}-first-admin-${unique()}@example.com`, roles: ["ADMIN"] },
    })
    const snapshotId = await approveSnapshot(uploadId, [SCORE, EMAIL])
    await createCodebook(study.id, { reviewedSnapshotId: snapshotId, entries: [SCORE, EMAIL] })
    await db.study.update({ where: { id: study.id }, data: { adminApproved: null } })
    mocks.getBlitzContext.mockResolvedValue({
      session: { userId: researcher.id, role: researcher.roles[0], $authorize: vi.fn() },
    })
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await deleteFixtures(`${PREFIX}-first`)
  })

  it("creates the template, stamps it and completes step 6", async () => {
    const { template, setupComplete } = await saveAsFirstTemplate("{{ var:score }}")

    expect(await templates()).toHaveLength(1)
    expect(template.content).toBe("{{ var:score }}")
    expect(setupComplete).toBe(true)
    expect((await readFlags(uploadId)).step6Completed).toBe(true)
  })

  it("has the admin notification delivered by the time the save returns", async () => {
    await saveAsFirstTemplate("{{ var:score }}")

    expect(await adminNotifications()).toHaveLength(1)
  })

  it("updates the existing template instead of failing when a second save still claims there is none", async () => {
    await saveAsFirstTemplate("{{ var:score }}")

    const { template } = await saveAsFirstTemplate("{{ var:score }} {{ var:email }}")

    const rows = await templates()
    expect(rows).toHaveLength(1)
    expect(rows[0].id).toBe(template.id)
    expect(rows[0].content).toBe("{{ var:score }} {{ var:email }}")
  })

  it("does not tell the admins a second time", async () => {
    await saveAsFirstTemplate("{{ var:score }}")
    await saveAsFirstTemplate("{{ var:score }} {{ var:email }}")

    expect(await adminNotifications()).toHaveLength(1)
  })
})
