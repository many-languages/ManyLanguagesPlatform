import { fetchCodebookMergedVariablesForStudy } from "@/src/features/codebook/server/getCodebookData"
import { collectReferencedVariableNames } from "@/src/features/feedback/domain/feedbackTemplatePersonalDataPolicy"
import type { FeedbackTemplateRscRow } from "@/src/features/feedback/feedbackTemplateRscSelect"
import { parseRequiredVariableNamesFromDb } from "@/src/features/feedback/domain/parseRequiredVariableNamesFromDb"

/**
 * DSL names a persisted template refers to whose variables the codebook has not covered yet.
 *
 * These are variables that entered the approved extraction after the codebook was last reviewed,
 * for example when more pilot runs were approved on a live study. Nobody has judged whether they
 * are personal data, so participant feedback must not read them. Empty for a study whose codebook
 * is up to date, which is every study with a complete setup.
 */
export async function getUnreviewedVariableReferencesForPersistedTemplate(
  studyId: number,
  template: Pick<FeedbackTemplateRscRow, "content" | "requiredVariableNames">
): Promise<string[]> {
  const { variables, codebook } = await fetchCodebookMergedVariablesForStudy(studyId)
  const unreviewedKeys = new Set(codebook?.missingKeys ?? [])
  if (unreviewedKeys.size === 0) return []

  const unreviewedNames = new Set(
    variables.filter((v) => unreviewedKeys.has(v.variableKey)).map((v) => v.dslKey)
  )
  return collectReferencedVariableNames(
    template.content,
    unreviewedNames,
    parseRequiredVariableNamesFromDb(template.requiredVariableNames) ?? undefined
  )
}
