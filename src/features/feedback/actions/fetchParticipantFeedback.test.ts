import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  getFeedbackTemplateForParticipantRsc: vi.fn(),
  evaluateStudySetup: vi.fn(),
  resolvePersistedFeedbackTemplateVariables: vi.fn(),
  getParticipantFeedback: vi.fn(),
}))

vi.mock("@/src/features/feedback/server/getFeedbackTemplate", () => ({
  getFeedbackTemplateForParticipantRsc: mocks.getFeedbackTemplateForParticipantRsc,
}))

vi.mock("@/src/features/studies/services", () => ({
  evaluateStudySetup: mocks.evaluateStudySetup,
}))

vi.mock("@/src/features/feedback/server/resolvePersistedFeedbackTemplateVariables", () => ({
  resolvePersistedFeedbackTemplateVariables: mocks.resolvePersistedFeedbackTemplateVariables,
}))

vi.mock("@/src/lib/jatos/jatosAccessService", () => ({
  getParticipantFeedback: mocks.getParticipantFeedback,
}))

import { fetchParticipantFeedbackAction } from "./fetchParticipantFeedback"

const studyId = 7
const jatosStudyId = 11

const enrolledTemplate = {
  id: 1,
  content: "Thank you for participating.",
  requiredVariableNames: null,
  createdAt: new Date("2026-01-01"),
  updatedAt: new Date("2026-01-01"),
}

type Issue = { code: string; step: 4 | 5 | 6; variableNames: string[] }

const issue = (code: string, step: 4 | 5 | 6, variableNames: string[] = []): Issue => ({
  code,
  step,
  variableNames,
})

const evaluation = (...issues: Issue[]) => ({
  uploadId: 1,
  issues,
  step5Completed: issues.length === 0,
  step6Completed: issues.length === 0,
})

const loadedEnriched = {
  id: 101,
  comment: "alice-pseudonym",
  componentResults: [{ path: "/c1", dataContent: null, data: {} }],
}

describe("fetchParticipantFeedbackAction (participant feedback boundary)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.evaluateStudySetup.mockResolvedValue(evaluation())
    mocks.resolvePersistedFeedbackTemplateVariables.mockResolvedValue({
      requiredVariableNames: null,
      variableKeysAllowlist: [],
    })
    mocks.getParticipantFeedback.mockResolvedValue({
      kind: "loaded" as const,
      enrichedResult: loadedEnriched,
      matchingResponseCount: 1,
      selectedResponseEndDate: Date.now(),
    })
  })

  it("returns not_authenticated when the participant template loader reports no session", async () => {
    mocks.getFeedbackTemplateForParticipantRsc.mockResolvedValue({ kind: "not_authenticated" })

    await expect(fetchParticipantFeedbackAction(studyId, "any-p", jatosStudyId)).resolves.toEqual({
      kind: "not_authenticated",
    })
    expect(mocks.getParticipantFeedback).not.toHaveBeenCalled()
  })

  it("returns not_enrolled when there is no participant row for this study", async () => {
    mocks.getFeedbackTemplateForParticipantRsc.mockResolvedValue({ kind: "not_enrolled" })

    await expect(fetchParticipantFeedbackAction(studyId, "any-p", jatosStudyId)).resolves.toEqual({
      kind: "not_enrolled",
    })
    expect(mocks.getParticipantFeedback).not.toHaveBeenCalled()
  })

  it("returns maintained when persisted template violates personal-data policy", async () => {
    mocks.getFeedbackTemplateForParticipantRsc.mockResolvedValue({
      kind: "ok",
      template: enrolledTemplate,
      userId: 5,
      participantStudyId: 99,
    })
    mocks.evaluateStudySetup.mockResolvedValue(
      evaluation(issue("feedback.personal_data", 6, ["email"]))
    )

    await expect(
      fetchParticipantFeedbackAction(studyId, "alice-pseudonym", jatosStudyId)
    ).resolves.toEqual({
      kind: "done",
      loaded: { kind: "maintained" },
    })
    expect(mocks.getParticipantFeedback).not.toHaveBeenCalled()
  })

  it("returns maintained when the template references variables the codebook has not reviewed yet", async () => {
    mocks.getFeedbackTemplateForParticipantRsc.mockResolvedValue({
      kind: "ok",
      template: enrolledTemplate,
      userId: 5,
      participantStudyId: 99,
    })
    mocks.evaluateStudySetup.mockResolvedValue(
      evaluation(
        issue("codebook.uncovered_variables", 5, ["followUp.email"]),
        issue("feedback.unreviewed_variables", 6, ["followUp.email"])
      )
    )

    await expect(
      fetchParticipantFeedbackAction(studyId, "alice-pseudonym", jatosStudyId)
    ).resolves.toEqual({
      kind: "done",
      loaded: { kind: "maintained" },
    })
    expect(mocks.getParticipantFeedback).not.toHaveBeenCalled()
  })

  it("returns maintained when the template no longer matches the approved extraction", async () => {
    mocks.getFeedbackTemplateForParticipantRsc.mockResolvedValue({
      kind: "ok",
      template: enrolledTemplate,
      userId: 5,
      participantStudyId: 99,
    })
    mocks.evaluateStudySetup.mockResolvedValue(
      evaluation(issue("feedback.missing_variables", 6, ["scoreA"]))
    )

    await expect(
      fetchParticipantFeedbackAction(studyId, "alice-pseudonym", jatosStudyId)
    ).resolves.toEqual({
      kind: "done",
      loaded: { kind: "maintained" },
    })
    expect(mocks.getParticipantFeedback).not.toHaveBeenCalled()
  })

  it("returns maintained while the study has no approved extraction and the template uses variables", async () => {
    mocks.getFeedbackTemplateForParticipantRsc.mockResolvedValue({
      kind: "ok",
      template: enrolledTemplate,
      userId: 5,
      participantStudyId: 99,
    })
    mocks.evaluateStudySetup.mockResolvedValue(
      evaluation(issue("extraction.missing", 4), issue("feedback.missing_variables", 6, ["score"]))
    )

    await expect(
      fetchParticipantFeedbackAction(studyId, "alice-pseudonym", jatosStudyId)
    ).resolves.toEqual({
      kind: "done",
      loaded: { kind: "maintained" },
    })
    expect(mocks.getParticipantFeedback).not.toHaveBeenCalled()
  })

  it("still serves a template without variables while no extraction is approved", async () => {
    mocks.getFeedbackTemplateForParticipantRsc.mockResolvedValue({
      kind: "ok",
      template: enrolledTemplate,
      userId: 5,
      participantStudyId: 99,
    })
    mocks.evaluateStudySetup.mockResolvedValue(evaluation(issue("extraction.missing", 4)))

    const result = await fetchParticipantFeedbackAction(studyId, "alice-pseudonym", jatosStudyId)

    expect(result).toMatchObject({ kind: "done", loaded: { kind: "loaded" } })
  })

  it("keeps serving feedback that is only waiting for the researcher to review again", async () => {
    mocks.getFeedbackTemplateForParticipantRsc.mockResolvedValue({
      kind: "ok",
      template: enrolledTemplate,
      userId: 5,
      participantStudyId: 99,
    })
    // A re-approval added variables the template does not use. Setup is incomplete, so nobody new
    // can join, but nothing the template shows is affected.
    mocks.evaluateStudySetup.mockResolvedValue(
      evaluation(
        issue("codebook.not_reviewed", 5),
        issue("codebook.uncovered_variables", 5, ["followUp.email"]),
        issue("feedback.not_reviewed", 6)
      )
    )

    const result = await fetchParticipantFeedbackAction(studyId, "alice-pseudonym", jatosStudyId)

    expect(result).toMatchObject({ kind: "done", loaded: { kind: "loaded" } })
    expect(mocks.getParticipantFeedback).toHaveBeenCalledTimes(1)
  })

  it("returns maintained when privacy policy checks throw (fail closed for participants)", async () => {
    mocks.getFeedbackTemplateForParticipantRsc.mockResolvedValue({
      kind: "ok",
      template: enrolledTemplate,
      userId: 5,
      participantStudyId: 99,
    })
    mocks.evaluateStudySetup.mockRejectedValue(new Error("db failure"))
    vi.spyOn(console, "error").mockImplementation(() => {})

    await expect(
      fetchParticipantFeedbackAction(studyId, "alice-pseudonym", jatosStudyId)
    ).resolves.toEqual({
      kind: "done",
      loaded: { kind: "maintained" },
    })
    expect(mocks.getParticipantFeedback).not.toHaveBeenCalled()
  })

  it("forwards enrollment ids to JATOS read and surfaces rendered markdown only on success", async () => {
    mocks.getFeedbackTemplateForParticipantRsc.mockResolvedValue({
      kind: "ok",
      template: enrolledTemplate,
      userId: 5,
      participantStudyId: 99,
    })

    const result = await fetchParticipantFeedbackAction(studyId, "alice-pseudonym", jatosStudyId)

    expect(mocks.getParticipantFeedback).toHaveBeenCalledTimes(1)
    expect(mocks.getParticipantFeedback).toHaveBeenCalledWith(
      expect.objectContaining({
        studyId,
        pseudonym: "alice-pseudonym",
        jatosStudyId,
        participantStudyId: 99,
        userId: 5,
        templateContent: enrolledTemplate.content,
      })
    )
    expect(result).toMatchObject({
      kind: "done",
      loaded: {
        kind: "loaded",
        matchingResponseCount: 1,
        renderedMarkdown: expect.any(String),
      },
    })
  })

  it("does not expose internal denial details when pseudonym does not match the enrolled participant", async () => {
    mocks.getFeedbackTemplateForParticipantRsc.mockResolvedValue({
      kind: "ok",
      template: enrolledTemplate,
      userId: 5,
      participantStudyId: 99,
    })
    mocks.getParticipantFeedback.mockImplementation(async ({ pseudonym }) => {
      if (pseudonym !== "alice-pseudonym") {
        throw new Error("Pseudonym does not match authenticated user")
      }
      return {
        kind: "loaded" as const,
        enrichedResult: loadedEnriched,
        matchingResponseCount: 1,
        selectedResponseEndDate: null,
      }
    })
    vi.spyOn(console, "error").mockImplementation(() => {})

    await expect(
      fetchParticipantFeedbackAction(studyId, "someone-else", jatosStudyId)
    ).resolves.toEqual({
      kind: "done",
      loaded: { kind: "failed", error: "Something went wrong. Please try again." },
    })
  })

  it("maps unexpected failures to a safe participant-facing message at the action boundary", async () => {
    mocks.getFeedbackTemplateForParticipantRsc.mockResolvedValue({
      kind: "ok",
      template: enrolledTemplate,
      userId: 5,
      participantStudyId: 99,
    })
    mocks.getParticipantFeedback.mockRejectedValue(new Error("internal orchestration exploded"))

    await expect(
      fetchParticipantFeedbackAction(studyId, "alice-pseudonym", jatosStudyId)
    ).resolves.toEqual({
      kind: "done",
      loaded: { kind: "failed", error: "Something went wrong. Please try again." },
    })
  })
})
