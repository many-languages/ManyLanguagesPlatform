import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import db, { type Study, type User } from "db"

const mocks = vi.hoisted(() => ({
  getBlitzContext: vi.fn(),
}))

vi.mock("@/src/app/blitz-server", () => ({
  getBlitzContext: mocks.getBlitzContext,
}))

import { STUDY_NOT_ACCEPTING_PARTICIPANTS_MESSAGE } from "../domain/participantStudyAccess"
import { joinStudy } from "./studyParticipationWrites"

const TEST_PREFIX = "join-study-db-test"

function uniqueSuffix() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function setSession(user: User) {
  mocks.getBlitzContext.mockResolvedValue({
    session: { userId: user.id, role: user.roles[0], $authorize: vi.fn() },
  })
}

async function createStudy(researcher: User, flags: { step5Completed: boolean }): Promise<Study> {
  return db.study.create({
    data: {
      title: `${TEST_PREFIX} study`,
      description: "DB-backed join study test",
      startDate: new Date("2026-01-01T00:00:00.000Z"),
      endDate: new Date("2026-12-31T00:00:00.000Z"),
      sampleSize: 10,
      payment: "none",
      length: "10 minutes",
      status: "OPEN",
      adminApproved: true,
      jatosStudyUUID: `${TEST_PREFIX}-${uniqueSuffix()}`,
      researchers: { create: { userId: researcher.id, role: "PI" } },
      FeedbackTemplate: { create: { content: "Thanks" } },
      jatosStudyUploads: {
        create: {
          versionNumber: 1,
          jatosStudyId: Math.floor(200000 + Math.random() * 100000),
          jatosFileName: "study.jzip",
          buildHash: `${TEST_PREFIX}-${uniqueSuffix()}`,
          step1Completed: true,
          step2Completed: true,
          step3Completed: true,
          step4Completed: true,
          step5Completed: flags.step5Completed,
          step6Completed: true,
        },
      },
    },
  })
}

describe("joinStudy while setup is incomplete", () => {
  let researcher: User
  let participant: User

  beforeEach(async () => {
    researcher = await db.user.create({
      data: {
        email: `${TEST_PREFIX}-researcher-${uniqueSuffix()}@example.com`,
        roles: ["RESEARCHER"],
      },
    })
    participant = await db.user.create({
      data: {
        email: `${TEST_PREFIX}-participant-${uniqueSuffix()}@example.com`,
        roles: ["PARTICIPANT"],
      },
    })
    setSession(participant)
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await db.study.deleteMany({ where: { title: { startsWith: TEST_PREFIX } } })
    await db.user.deleteMany({ where: { email: { startsWith: TEST_PREFIX } } })
  })

  it("lets a new participant join a study with a complete setup", async () => {
    const study = await createStudy(researcher, { step5Completed: true })

    const joined = await joinStudy(study.id)

    expect(joined.pseudonym).toEqual(expect.any(String))
    await expect(
      db.participantStudy.count({ where: { studyId: study.id, userId: participant.id } })
    ).resolves.toBe(1)
  })

  it("rejects a new participant while the setup is incomplete, and creates no enrolment", async () => {
    // e.g. a larger pilot was approved on the live study and the codebook is not updated yet
    const study = await createStudy(researcher, { step5Completed: false })

    await expect(joinStudy(study.id)).rejects.toThrow(STUDY_NOT_ACCEPTING_PARTICIPANTS_MESSAGE)

    await expect(db.participantStudy.count({ where: { studyId: study.id } })).resolves.toBe(0)
  })

  it("does not turn away a participant who already joined", async () => {
    const study = await createStudy(researcher, { step5Completed: true })
    const first = await joinStudy(study.id)
    await db.jatosStudyUpload.updateMany({
      where: { studyId: study.id },
      data: { step5Completed: false },
    })

    await expect(joinStudy(study.id)).resolves.toEqual(first)
  })

  it("reports an unknown study as not found", async () => {
    await expect(joinStudy(2_000_000_000)).rejects.toThrow("Study not found")
  })
})
