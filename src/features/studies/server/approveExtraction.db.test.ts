import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import db, { type Study, type User } from "db"
import type { EnrichedJatosStudyResult } from "@/src/types/jatos"

const mocks = vi.hoisted(() => ({
  getBlitzContext: vi.fn(),
  getAllPilotResults: vi.fn(),
}))

vi.mock("@/src/app/blitz-server", () => ({ getBlitzContext: mocks.getBlitzContext }))
vi.mock("next/cache", () => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }))
vi.mock("./getAllPilotResults", () => ({ getAllPilotResultsRsc: mocks.getAllPilotResults }))
// The extraction cache lives in Redis; every call here should extract from the mocked results.
vi.mock("@/src/lib/redis", () => ({
  redis: { get: async () => null, set: async () => "OK" },
}))

import { approveExtraction } from "./studyExtractionWrites"
import { evaluateStudySetup } from "./setupEvaluation"
import {
  createCodebook,
  createResearcherWithStudy,
  createTemplate,
  deleteFixtures,
  readFlags,
} from "./setupEvaluation.fixtures"

const PREFIX = "approve-extraction-db-test"

function run(id: number, data: Record<string, unknown>): EnrichedJatosStudyResult {
  return {
    id,
    studyState: "FINISHED",
    comment: "pilot:marker",
    componentResults: [
      {
        componentId: 1,
        dataContent: JSON.stringify(data),
        parsedData: data,
        detectedFormat: { format: "json" },
      },
    ],
  } as unknown as EnrichedJatosStudyResult
}

// Participants who answered the main branch, and one who also took the follow-up branch.
const MAIN = { score: 3, task: { rt: 100 } }
const FOLLOW_UP = { score: 4, task: { rt: 120 }, followUp: { email: "a@b.c" } }

async function variablesOf(snapshotId: number) {
  return db.studyVariable.findMany({
    where: { extractionSnapshotId: snapshotId },
    select: { variableKey: true, dslKey: true, variableName: true },
    orderBy: { position: "asc" },
  })
}

describe("approveExtraction and the derived setup steps", () => {
  let researcher: User
  let study: Study
  let uploadId: number

  const approveWith = async (...results: EnrichedJatosStudyResult[]) => {
    mocks.getAllPilotResults.mockResolvedValue(results)
    return approveExtraction({ studyId: study.id })
  }

  /** The researcher reviews the codebook and the template against the approved snapshot. */
  const reviewEverything = async (snapshotId: number, templateNames: string[]) => {
    const variables = await variablesOf(snapshotId)
    await createCodebook(study.id, { reviewedSnapshotId: snapshotId, entries: variables })
    await createTemplate(study.id, { reviewedSnapshotId: snapshotId, names: templateNames })
    await db.jatosStudyUpload.update({
      where: { id: uploadId },
      data: { step5Completed: true, step6Completed: true },
    })
  }

  beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {})
    ;({ researcher, study, uploadId } = await createResearcherWithStudy(PREFIX))
    mocks.getBlitzContext.mockResolvedValue({
      session: { userId: researcher.id, role: researcher.roles[0], $authorize: vi.fn() },
    })
  })

  afterEach(async () => {
    vi.restoreAllMocks()
    mocks.getAllPilotResults.mockReset()
    await deleteFixtures(PREFIX)
  })

  it("completes step 4 only, on a first approval", async () => {
    await approveWith(run(1, MAIN))

    expect(await readFlags(uploadId)).toMatchObject({
      step4Completed: true,
      step5Completed: false,
      step6Completed: false,
    })
  })

  it("keeps a finished setup finished when more runs add no new variables", async () => {
    const first = await approveWith(run(1, MAIN))
    await reviewEverything(first.extractionSnapshotId, ["score"])

    const second = await approveWith(run(1, MAIN), run(2, MAIN), run(3, MAIN))

    expect(second.extractionSnapshotId).not.toBe(first.extractionSnapshotId)
    expect(await readFlags(uploadId)).toMatchObject({
      approvedExtractionId: second.extractionSnapshotId,
      step5Completed: true,
      step6Completed: true,
    })
    const stamps = await Promise.all([
      db.codebook.findUnique({ where: { studyId: study.id } }),
      db.feedbackTemplate.findUnique({ where: { studyId: study.id } }),
    ])
    expect(stamps.map((row) => row?.reviewedSnapshotId)).toEqual([
      second.extractionSnapshotId,
      second.extractionSnapshotId,
    ])
  })

  it("approving identical data again changes nothing", async () => {
    const first = await approveWith(run(1, MAIN))
    await reviewEverything(first.extractionSnapshotId, ["score"])

    const again = await approveWith(run(1, MAIN))

    expect(again.extractionSnapshotId).toBe(first.extractionSnapshotId)
    expect(await readFlags(uploadId)).toMatchObject({ step5Completed: true, step6Completed: true })
  })

  describe("when another branch of the study adds variables", () => {
    let firstSnapshot: number

    beforeEach(async () => {
      firstSnapshot = (await approveWith(run(1, MAIN))).extractionSnapshotId
      await reviewEverything(firstSnapshot, ["score"])
    })

    it("pauses the codebook and the template, but does not withhold feedback", async () => {
      await approveWith(run(1, MAIN), run(2, FOLLOW_UP))

      expect(await readFlags(uploadId)).toMatchObject({
        step4Completed: true,
        step5Completed: false,
        step6Completed: false,
      })
      const evaluation = await evaluateStudySetup(study.id)
      expect(evaluation.issues.map((issue) => issue.code).sort()).toEqual([
        "codebook.not_reviewed",
        "codebook.uncovered_variables",
        "feedback.not_reviewed",
      ])
      // The template only uses `score`, which is unchanged, so finished participants keep it.
      expect(
        evaluation.issues.filter(
          (issue) => issue.code.startsWith("feedback.") && issue.code !== "feedback.not_reviewed"
        )
      ).toEqual([])
    })

    it("lists the new variables as uncovered", async () => {
      await approveWith(run(1, MAIN), run(2, FOLLOW_UP))

      const evaluation = await evaluateStudySetup(study.id)
      const uncovered = evaluation.issues.find(
        (issue) => issue.code === "codebook.uncovered_variables"
      )
      expect(uncovered?.variableNames).toEqual(["followUp.email"])
    })

    it("withholds feedback when a variable the template uses is gone from the new snapshot", async () => {
      // The template also used `task.rt`; the next approval no longer produces it.
      await db.feedbackTemplate.update({
        where: { studyId: study.id },
        data: {
          content: "{{ var:score }} {{ var:task.rt }}",
          requiredVariableNames: ["score", "task.rt"],
        },
      })

      await approveWith(run(1, { score: 3 }))

      const evaluation = await evaluateStudySetup(study.id)
      const missing = evaluation.issues.find((issue) => issue.code === "feedback.missing_variables")
      expect(missing?.variableNames).toEqual(["task.rt"])
      expect((await readFlags(uploadId)).step6Completed).toBe(false)
    })
  })

  describe("telling the researchers", () => {
    const notifications = () =>
      db.notificationRecipient.findMany({
        where: { userId: researcher.id, notification: { studyId: study.id } },
        include: { notification: true },
      })

    it("sends nothing for the first approval, when setup was never complete", async () => {
      await approveWith(run(1, MAIN))

      expect(await notifications()).toEqual([])
    })

    it("tells the researchers when a new branch pauses a live study that was complete", async () => {
      const first = await approveWith(run(1, MAIN))
      await reviewEverything(first.extractionSnapshotId, ["score"])

      await approveWith(run(1, MAIN), run(2, FOLLOW_UP))

      const [received] = await notifications()
      expect(received.notification.message).toContain("Step 5:")
      expect(received.notification.message).toContain("followUp.email")
      expect(received.notification.message).not.toContain("maintenance message")
    })

    it("sends nothing when more runs add no variables and the setup stays complete", async () => {
      const first = await approveWith(run(1, MAIN))
      await reviewEverything(first.extractionSnapshotId, ["score"])

      await approveWith(run(1, MAIN), run(2, MAIN))

      expect(await notifications()).toEqual([])
    })

    it("sends nothing for a study that is not open for participants", async () => {
      const first = await approveWith(run(1, MAIN))
      await reviewEverything(first.extractionSnapshotId, ["score"])
      await db.study.update({ where: { id: study.id }, data: { status: "CLOSED" } })

      await approveWith(run(1, MAIN), run(2, FOLLOW_UP))

      expect(await notifications()).toEqual([])
    })
  })

  it("settles back to complete once the researcher saves against the new snapshot", async () => {
    const first = await approveWith(run(1, MAIN))
    await reviewEverything(first.extractionSnapshotId, ["score"])
    const second = await approveWith(run(1, MAIN), run(2, FOLLOW_UP))
    expect((await readFlags(uploadId)).step5Completed).toBe(false)

    // What saving the codebook and the template does, as the writers test covers in detail.
    const variables = await variablesOf(second.extractionSnapshotId)
    await db.codebookEntry.deleteMany({ where: { codebook: { studyId: study.id } } })
    await db.codebook.update({
      where: { studyId: study.id },
      data: {
        reviewedSnapshotId: second.extractionSnapshotId,
        entries: {
          create: variables.map((variable) => ({
            ...variable,
            description: "described",
            personalData: false,
          })),
        },
      },
    })
    await db.feedbackTemplate.update({
      where: { studyId: study.id },
      data: { reviewedSnapshotId: second.extractionSnapshotId },
    })
    const evaluation = await evaluateStudySetup(study.id)

    expect(evaluation.issues).toEqual([])
    expect(evaluation.step5Completed && evaluation.step6Completed).toBe(true)
  })
})
