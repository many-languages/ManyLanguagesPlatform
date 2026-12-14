import type { SetupIssue } from "./setupIssues"

const MAX_NAMES_SHOWN = 5

/** `a, b, c` for a short list, `a, b, c, d, e and 3 more` for a long one. */
export function formatVariableNames(names: readonly string[]): string {
  if (names.length <= MAX_NAMES_SHOWN) return names.join(", ")
  const shown = names.slice(0, MAX_NAMES_SHOWN).join(", ")
  return `${shown} and ${names.length - MAX_NAMES_SHOWN} more`
}

/**
 * What the researcher has to do about an issue, written for the setup progress card. Says what is
 * wrong and what to do, never why the platform checks it.
 */
export function describeSetupIssue(issue: SetupIssue): string {
  const names = formatVariableNames(issue.variableNames)

  switch (issue.code) {
    case "extraction.missing":
      return "Approve the extracted variables."
    case "extraction.no_variables":
      return "The approved extraction has no variables. Run more pilots and approve again."
    case "codebook.not_reviewed":
      return "Review your codebook against the current variables and save it."
    case "codebook.uncovered_variables":
      return `These variables have no codebook entry yet: ${names}.`
    case "codebook.missing_descriptions":
      return `These variables need a description: ${names}.`
    case "feedback.not_reviewed":
      return "Open your feedback template and save it to confirm it still fits."
    case "feedback.missing_variables":
      return `Your feedback uses variables that are no longer extracted: ${names}. Remove them from the template.`
    case "feedback.personal_data":
      return `Your feedback uses variables marked as personal data: ${names}. Remove them from the template, or unmark them in the codebook if they are not personal data.`
    case "feedback.unreviewed_variables":
      return `Your feedback uses variables that are not in your codebook yet: ${names}. Describe them in the codebook first.`
  }
}
