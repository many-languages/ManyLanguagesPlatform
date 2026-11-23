import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import db, { type Study, type User } from "db"

const mocks = vi.hoisted(() => ({
  getBlitzContext: vi.fn(),
}))

vi.mock("@/src/app/blitz-server", () => ({
  getBlitzContext: mocks.getBlitzContext,
}))

import { getUnreviewedVariableReferencesForPersistedTemplate } from "./feedbackTemplateUnreviewedVariables"

const TEST_PREFIX = "unreviewed-variables-db-test"

const ORIGINAL = [
  { variableKey: "$.task.rt", variableName: "rt", dslKey: "task.rt" },
  { variableKey: "$.score", variableName: "score", dslKey: "score" },
]
// Variables a later, larger pilot adds on a live study.
const ADDED = [
  { variableKey: "$.followUp.email", variableName: "email", dslKey: "followUp.email" },
  { variableKey: "$.task.latency", variableName: "latency", dslKey: "task.latency" },
]

const template = (...names: string[]) => ({
  content: names.map((name) => `{{ var:${name} }}`).join(" "),
  requiredVariableNames: names,
})

function uniqueSuffix() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

async function createStudy(researcher: User): Promise<Study> {
  return db.study.create({
    data: {
      title: `${TEST_PREFIX} study`,
      description: "DB-backed unreviewed variable test study",
      startDate: new Date("2026-01-01T00:00:00.000Z"),
      endDate: new Date("2026-12-31T00:00:00.000Z"),
      sampleSize: 10,
      payment: "none",
      length: "10 minutes",
      status: "OPEN",
      adminApproved: true,
      jatosStudyUUID: `${TEST_PREFIX}-${uniqueSuffix()}`,
      researchers: { create: { userId: researcher.id, role: "PI" } },
      jatosStudyUploads: {
        create: {
          versionNumber: 1,
          jatosStudyId: Math.floor(200000 + Math.random() * 100000),
          jatosFileName: "study.jzip",
          buildHash: `${TEST_PREFIX}-${uniqueSuffix()}`,
        },
      },
    },
  })
}

/** Approves a snapshot holding `variables`, the way approving an extraction does. */
async function approveExtraction(studyId: number, variables: typeof ORIGINAL) {
  const upload = await db.jatosStudyUpload.findFirstOrThrow({ where: { studyId } })
  const dataset = await db.pilotDatasetSnapshot.create({
    data: {
      jatosStudyUploadId: upload.id,
      pilotDatasetHash: `${TEST_PREFIX}-dataset-${uniqueSuffix()}`,
      pilotRunCount: 1,
      pilotRunIds: [1],
      markerTokens: ["pilot:marker"],
    },
  })
  const extraction = await db.extractionSnapshot.create({
    data: {
      jatosStudyUploadId: upload.id,
      pilotDatasetSnapshotId: dataset.id,
      status: "APPROVED",
      approvedAt: new Date(),
      extractorVersion: "test",
      variables: {
        create: variables.map((v, position) => ({ ...v, type: "number", position })),
      },
    },
  })
  await db.jatosStudyUpload.update({
    where: { id: upload.id },
    data: { approvedExtractionId: extraction.id },
  })
}

async function createCodebook(
  studyId: number,
  reviewed: typeof ORIGINAL,
  groupKeys: string[] = []
) {
  await db.codebook.create({
    data: {
      studyId,
      entries: {
        create: reviewed.map((v) => ({ ...v, description: `${v.variableName} description` })),
      },
      groups: { create: groupKeys.map((groupKey) => ({ groupKey, description: "group" })) },
    },
  })
}

describe("getUnreviewedVariableReferencesForPersistedTemplate", () => {
  let researcher: User
  let study: Study

  beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    researcher = await db.user.create({
      data: { email: `${TEST_PREFIX}-${uniqueSuffix()}@example.com`, roles: ["RESEARCHER"] },
    })
    mocks.getBlitzContext.mockResolvedValue({
      session: { userId: researcher.id, role: researcher.roles[0], $authorize: vi.fn() },
    })
    study = await createStudy(researcher)
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    await db.study.deleteMany({ where: { title: { startsWith: TEST_PREFIX } } })
    await db.user.deleteMany({ where: { email: { startsWith: TEST_PREFIX } } })
  })

  it("is empty while the codebook covers every approved variable", async () => {
    await approveExtraction(study.id, ORIGINAL)
    await createCodebook(study.id, ORIGINAL)

    await expect(
      getUnreviewedVariableReferencesForPersistedTemplate(study.id, template("task.rt", "score"))
    ).resolves.toEqual([])
  })

  describe("after a larger pilot is approved on a live study", () => {
    beforeEach(async () => {
      await approveExtraction(study.id, ORIGINAL)
      await createCodebook(study.id, ORIGINAL)
      // Re-approval: the new snapshot is a superset, and the codebook has not caught up yet.
      await approveExtraction(study.id, [...ORIGINAL, ...ADDED])
    })

    it("keeps serving a template that only uses variables the codebook already covered", async () => {
      await expect(
        getUnreviewedVariableReferencesForPersistedTemplate(study.id, template("task.rt", "score"))
      ).resolves.toEqual([])
    })

    it("flags a template that uses a variable added since the last codebook review", async () => {
      await expect(
        getUnreviewedVariableReferencesForPersistedTemplate(
          study.id,
          template("score", "followUp.email")
        )
      ).resolves.toEqual(["followUp.email"])
    })

    it("also checks the stored required names, not just the template body", async () => {
      await expect(
        getUnreviewedVariableReferencesForPersistedTemplate(study.id, {
          content: "No placeholders in the body.",
          requiredVariableNames: ["followUp.email"],
        })
      ).resolves.toEqual(["followUp.email"])
    })
  })

  it("treats a variable covered by a codebook group as reviewed", async () => {
    await approveExtraction(study.id, ORIGINAL)
    await createCodebook(study.id, ORIGINAL, ["task"])
    await approveExtraction(study.id, [...ORIGINAL, ...ADDED])

    // `task.latency` falls under the reviewed `task` group; `followUp.email` does not.
    await expect(
      getUnreviewedVariableReferencesForPersistedTemplate(
        study.id,
        template("task.latency", "followUp.email")
      )
    ).resolves.toEqual(["followUp.email"])
  })

  it("is empty when the study has no codebook yet", async () => {
    await approveExtraction(study.id, ORIGINAL)

    await expect(
      getUnreviewedVariableReferencesForPersistedTemplate(study.id, template("score"))
    ).resolves.toEqual([])
  })
})
