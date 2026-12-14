import { getParticipantFeedback } from "@/src/lib/jatos/jatosAccessService"
import { mapJatosErrorToUserMessage } from "@/src/lib/jatos/errors"
import { getFeedbackTemplateForParticipantRsc } from "./getFeedbackTemplate"
import type {
  LoadParticipantFeedbackPipelineResult,
  ParticipantFeedbackMarkdownLoadResult,
} from "@/src/features/feedback/types"
import { evaluateStudySetup } from "@/src/features/studies/services"
import { feedbackWithholdingIssues } from "@/src/features/studies/domain/setup/setupIssues"
import { resolvePersistedFeedbackTemplateVariables } from "./resolvePersistedFeedbackTemplateVariables"
import { renderStaticFeedbackMarkdownForPersistedTemplate } from "./renderFeedbackServer"

/**
 * Full participant feedback load: template from DB (same access as RSC) + JATOS + render.
 * Used by RSC and `fetchParticipantFeedbackAction` so refresh always uses current DB template.
 */
export async function loadParticipantFeedbackViewModel(
  studyId: number,
  pseudonym: string,
  jatosStudyId: number
): Promise<LoadParticipantFeedbackPipelineResult> {
  const access = await getFeedbackTemplateForParticipantRsc(studyId)

  if (access.kind === "not_authenticated") {
    return { kind: "not_authenticated" }
  }
  if (access.kind === "not_enrolled") {
    return { kind: "not_enrolled" }
  }

  const { template, userId, participantStudyId } = access
  if (!template) {
    return { kind: "no_template" }
  }

  // Feedback is shown only while the saved template is safe to render: everything it uses exists
  // in the approved extraction, is covered by the codebook and is not personal data. This does not
  // depend on the whole setup being complete, so participants who already finished keep their
  // feedback while the researcher catches up after approving a new extraction on a live study.
  let withheld: boolean
  try {
    const { issues } = await evaluateStudySetup(studyId)
    withheld = feedbackWithholdingIssues(issues).length > 0
  } catch (error) {
    console.error("Error checking whether feedback can be shown:", error)
    // Same UX as policy violations: do not expose internals to participants.
    return { kind: "done", loaded: { kind: "maintained" } }
  }
  if (withheld) {
    return { kind: "done", loaded: { kind: "maintained" } }
  }

  try {
    const { requiredVariableNames, variableKeysAllowlist } =
      await resolvePersistedFeedbackTemplateVariables(template, studyId)

    const loaded = await loadParticipantFeedbackRenderedMarkdown({
      studyId,
      pseudonym,
      jatosStudyId,
      participantStudyId,
      userId,
      templateContent: template.content,
      requiredVariableNames,
      variableKeysAllowlist,
    })

    return { kind: "done", loaded }
  } catch (error) {
    console.error("Error loading participant feedback:", error)
    return {
      kind: "done",
      loaded: { kind: "failed", error: mapJatosErrorToUserMessage(error) },
    }
  }
}

export async function loadParticipantFeedbackRenderedMarkdown(input: {
  studyId: number
  pseudonym: string
  jatosStudyId: number
  participantStudyId?: number
  userId: number
  templateContent: string
  requiredVariableNames?: string[] | null
  variableKeysAllowlist: string[]
}): Promise<ParticipantFeedbackMarkdownLoadResult> {
  const result = await getParticipantFeedback({
    studyId: input.studyId,
    pseudonym: input.pseudonym,
    jatosStudyId: input.jatosStudyId,
    participantStudyId: input.participantStudyId,
    userId: input.userId,
    templateContent: input.templateContent,
    variableKeysAllowlist: input.variableKeysAllowlist,
  })

  if (result.kind === "not_completed") {
    return { kind: "not_completed" }
  }
  if (result.kind === "failed") {
    return { kind: "failed", error: result.error }
  }

  const renderedMarkdown = renderStaticFeedbackMarkdownForPersistedTemplate({
    templateContent: input.templateContent,
    requiredVariableNames: input.requiredVariableNames ?? null,
    variableKeysAllowlist: input.variableKeysAllowlist,
    enrichedResult: result.enrichedResult,
    aggregatedAcrossStats: result.aggregatedAcrossStats,
  })

  return {
    kind: "loaded",
    renderedMarkdown,
    matchingResponseCount: result.matchingResponseCount,
    selectedResponseEndDate: result.selectedResponseEndDate,
  }
}
