import {
  findWinningGroupKey,
  variableHasDescriptionCoverage,
} from "@/src/features/codebook/domain/codebookGroups"
import { extractRequiredVariableNames } from "@/src/features/feedback/domain/requiredVariableNames"
import type { SetupIssue } from "./setupIssues"

export type SetupEvaluationInput = {
  /** Approved extraction snapshot of the latest upload; null until step 4 is approved. */
  approvedSnapshotId: number | null
  /** Variables of the approved snapshot. */
  variables: ReadonlyArray<{ variableKey: string; dslKey: string }>
  codebook: {
    reviewedSnapshotId: number | null
    entries: ReadonlyArray<{
      variableKey: string
      description: string | null
      personalData: boolean
    }>
    groups: Array<{ groupKey: string; description: string | null }>
  } | null
  template: {
    reviewedSnapshotId: number | null
    content: string
    /** Stored DSL names, or null when the stored JSON is missing or malformed. */
    requiredVariableNames: string[] | null
  } | null
}

export type SetupEvaluation = {
  issues: SetupIssue[]
  /** Derived: the codebook is reviewed for the approved snapshot and covers every variable. */
  step5Completed: boolean
  /** Derived: the template is reviewed for the approved snapshot and safe to render. */
  step6Completed: boolean
}

const sorted = (names: Iterable<string>) => [...new Set(names)].sort()

/**
 * Every variable name the template refers to. The body and the stored list are both read: the
 * stored list could be stale, and a name that only one of them mentions must not slip past the
 * privacy and coverage checks.
 */
function referencedNames(template: NonNullable<SetupEvaluationInput["template"]>): string[] {
  return [
    ...new Set([
      ...extractRequiredVariableNames(template.content),
      ...(template.requiredVariableNames ?? []),
    ]),
  ]
}

/**
 * Decides which parts of setup are complete from the stored artifacts alone (no I/O).
 *
 * Steps 1 to 4 are things the researcher does, so their flags are stored as they happen. Steps 5
 * and 6 only mean something relative to the snapshot approved in step 4, so they are derived here
 * and written back by `recomputeSetupFlags`, which is the only writer of those two flags.
 */
export function evaluateSetup(input: SetupEvaluationInput): SetupEvaluation {
  const { approvedSnapshotId, variables, codebook, template } = input

  if (approvedSnapshotId === null) {
    const issues: SetupIssue[] = [{ code: "extraction.missing", step: 4, variableNames: [] }]
    // Without an approved extraction nothing a template refers to can be checked, so every
    // reference is unresolved. A template that refers to nothing is unaffected.
    const referenced = template ? referencedNames(template) : []
    if (referenced.length > 0) {
      issues.push({
        code: "feedback.missing_variables",
        step: 6,
        variableNames: sorted(referenced),
      })
    }
    return { issues, step5Completed: false, step6Completed: false }
  }

  const issues: SetupIssue[] = []
  if (variables.length === 0) {
    issues.push({ code: "extraction.no_variables", step: 4, variableNames: [] })
  }

  const entryByKey = new Map((codebook?.entries ?? []).map((entry) => [entry.variableKey, entry]))
  const groups = codebook?.groups ?? []
  const groupKeys = groups.map((group) => group.groupKey)
  const isCovered = (variable: { variableKey: string; dslKey: string }) =>
    entryByKey.has(variable.variableKey) ||
    findWinningGroupKey(variable.dslKey, groupKeys) !== undefined

  const uncovered = variables.filter((variable) => !isCovered(variable))

  // Step 5: codebook.
  if (!codebook || codebook.reviewedSnapshotId !== approvedSnapshotId) {
    issues.push({ code: "codebook.not_reviewed", step: 5, variableNames: [] })
  }
  if (codebook && uncovered.length > 0) {
    issues.push({
      code: "codebook.uncovered_variables",
      step: 5,
      variableNames: sorted(uncovered.map((variable) => variable.dslKey)),
    })
  }
  const undescribed = variables.filter(
    (variable) =>
      isCovered(variable) &&
      !variableHasDescriptionCoverage(
        variable.dslKey,
        entryByKey.get(variable.variableKey)?.description,
        groups
      )
  )
  if (undescribed.length > 0) {
    issues.push({
      code: "codebook.missing_descriptions",
      step: 5,
      variableNames: sorted(undescribed.map((variable) => variable.dslKey)),
    })
  }

  // Step 6: feedback template.
  if (!template || template.reviewedSnapshotId !== approvedSnapshotId) {
    issues.push({ code: "feedback.not_reviewed", step: 6, variableNames: [] })
  }
  if (template) {
    const referenced = new Set(referencedNames(template))
    const byDslKey = new Map(variables.map((variable) => [variable.dslKey, variable]))

    const missing = [...referenced].filter((name) => !byDslKey.has(name))
    if (missing.length > 0) {
      issues.push({ code: "feedback.missing_variables", step: 6, variableNames: sorted(missing) })
    }

    const existing = [...referenced].flatMap((name) => {
      const variable = byDslKey.get(name)
      return variable ? [variable] : []
    })

    const personal = existing.filter(
      (variable) => entryByKey.get(variable.variableKey)?.personalData === true
    )
    if (personal.length > 0) {
      issues.push({
        code: "feedback.personal_data",
        step: 6,
        variableNames: sorted(personal.map((variable) => variable.dslKey)),
      })
    }

    // Nobody has judged whether these are personal data, so feedback must not read them.
    const unreviewed = existing.filter((variable) => !isCovered(variable))
    if (unreviewed.length > 0) {
      issues.push({
        code: "feedback.unreviewed_variables",
        step: 6,
        variableNames: sorted(unreviewed.map((variable) => variable.dslKey)),
      })
    }
  }

  const stepHasIssue = (step: SetupIssue["step"]) => issues.some((issue) => issue.step === step)
  return {
    issues,
    step5Completed: !stepHasIssue(4) && !stepHasIssue(5),
    step6Completed: !stepHasIssue(6),
  }
}
