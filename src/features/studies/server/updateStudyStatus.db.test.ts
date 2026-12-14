import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import db, { type Study, type User } from "db"

const mocks = vi.hoisted(() => ({
  getBlitzContext: vi.fn(),
  sendNotification: vi.fn(),
}))

vi.mock("@/src/app/blitz-server", () => ({ getBlitzContext: mocks.getBlitzContext }))
vi.mock("@/src/features/notifications/index.server", () => ({
  sendNotification: mocks.sendNotification,
}))

import { updateStudyStatus } from "./studyLifecycleWrites"
import { LAUNCH_BLOCKED_BY_SETUP_MESSAGE } from "../domain/setup/setupMessages"
import { createResearcherWithStudy, deleteFixtures } from "./setupEvaluation.fixtures"

const PREFIX = "update-study-status-db-test"

describe("updateStudyStatus and an incomplete setup", () => {
  let researcher: User
  let study: Study
  let uploadId: number

  const setStatus = (status: "OPEN" | "CLOSED") =>
    db.study.update({ where: { id: study.id }, data: { status } })
  const completeSetup = () =>
    db.jatosStudyUpload.update({
      where: { id: uploadId },
      data: { step4Completed: true, step5Completed: true, step6Completed: true },
    })

  beforeEach(async () => {
    ;({ researcher, study, uploadId } = await createResearcherWithStudy(PREFIX))
    mocks.sendNotification.mockResolvedValue(undefined)
    mocks.getBlitzContext.mockResolvedValue({
      session: {
        userId: researcher.id,
        role: researcher.roles[0],
        $authorize: vi.fn(),
      },
    })
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await deleteFixtures(PREFIX)
  })

  it("refuses to launch a study whose setup is incomplete", async () => {
    await setStatus("CLOSED")

    await expect(updateStudyStatus({ studyId: study.id, status: "OPEN" })).rejects.toThrow(
      LAUNCH_BLOCKED_BY_SETUP_MESSAGE
    )

    expect((await db.study.findUniqueOrThrow({ where: { id: study.id } })).status).toBe("CLOSED")
  })

  it("launches a study once its setup is complete", async () => {
    await setStatus("CLOSED")
    await completeSetup()

    await expect(updateStudyStatus({ studyId: study.id, status: "OPEN" })).resolves.toMatchObject({
      status: "OPEN",
    })
  })

  it("lets the researcher pause a live study even though its setup became incomplete", async () => {
    // Open, with step 4 to 6 not complete: the state a live study is in after a re-approval.
    await setStatus("OPEN")

    await expect(updateStudyStatus({ studyId: study.id, status: "CLOSED" })).resolves.toMatchObject(
      {
        status: "CLOSED",
      }
    )
  })

  it("still requires admin approval to launch", async () => {
    await setStatus("CLOSED")
    await completeSetup()
    await db.study.update({ where: { id: study.id }, data: { adminApproved: null } })

    await expect(updateStudyStatus({ studyId: study.id, status: "OPEN" })).rejects.toThrow(
      /approved by an administrator/i
    )
  })
})
