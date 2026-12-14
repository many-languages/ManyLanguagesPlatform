/**
 * Problems that keep a study's setup from being complete, found by `evaluateSetup`.
 *
 * Every issue names the setup step that fixes it. Any issue keeps new participants out and blocks
 * the cleaned download; only some also stop finished participants from seeing their feedback.
 */
export const SETUP_ISSUE_CODES = [
  "extraction.missing",
  "extraction.no_variables",
  "codebook.not_reviewed",
  "codebook.uncovered_variables",
  "codebook.missing_descriptions",
  "feedback.not_reviewed",
  "feedback.missing_variables",
  "feedback.personal_data",
  "feedback.unreviewed_variables",
] as const

export type SetupIssueCode = (typeof SETUP_ISSUE_CODES)[number]

export type SetupIssue = {
  code: SetupIssueCode
  /** The setup step where the researcher fixes this. */
  step: 4 | 5 | 6
  /** DSL names (`dslKey`) the issue is about. Empty when it concerns the step as a whole. */
  variableNames: string[]
}

/**
 * Issues after which the saved feedback template must not be rendered for participants.
 *
 * A template that is merely not re-reviewed against the latest snapshot (`feedback.not_reviewed`)
 * is still safe to show: everything it uses exists, is covered by the codebook and is not personal
 * data. Finished participants therefore keep their feedback while the researcher catches up.
 *
 * `extraction.missing` does not withhold by itself. A template that refers to variables is caught
 * by `feedback.missing_variables`, since nothing can be resolved without an extraction, and a
 * template that refers to none has nothing to protect.
 */
const WITHHOLDS_FEEDBACK: ReadonlySet<SetupIssueCode> = new Set<SetupIssueCode>([
  "feedback.missing_variables",
  "feedback.personal_data",
  "feedback.unreviewed_variables",
])

export function issueWithholdsFeedback(issue: SetupIssue): boolean {
  return WITHHOLDS_FEEDBACK.has(issue.code)
}

export function feedbackWithholdingIssues(issues: readonly SetupIssue[]): SetupIssue[] {
  return issues.filter(issueWithholdsFeedback)
}
