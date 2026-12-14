import { describe, expect, it } from "vitest"
import { evaluateSetup, type SetupEvaluationInput } from "./evaluateSetup"
import { feedbackWithholdingIssues, type SetupIssueCode } from "./setupIssues"

const A = 10 // the approved snapshot
const OLDER = 9 // a snapshot the artifact was reviewed against before

const VARIABLES = [
  { variableKey: "$.score", dslKey: "score" },
  { variableKey: "$.task.rt", dslKey: "task.rt" },
  { variableKey: "$.email", dslKey: "email" },
]

const entry = (
  variableKey: string,
  overrides: Partial<{ description: string | null; personalData: boolean }> = {}
) => ({
  variableKey,
  description: "described",
  personalData: false,
  ...overrides,
})

const fullCodebook = (overrides: Partial<NonNullable<SetupEvaluationInput["codebook"]>> = {}) => ({
  reviewedSnapshotId: A,
  entries: VARIABLES.map((v) => entry(v.variableKey)),
  groups: [],
  ...overrides,
})

const templateUsing = (
  names: string[],
  overrides: Partial<NonNullable<SetupEvaluationInput["template"]>> = {}
) => ({
  reviewedSnapshotId: A,
  content: names.map((name) => `{{ var:${name} }}`).join(" "),
  requiredVariableNames: names,
  ...overrides,
})

const complete = (overrides: Partial<SetupEvaluationInput> = {}): SetupEvaluationInput => ({
  approvedSnapshotId: A,
  variables: VARIABLES,
  codebook: fullCodebook(),
  template: templateUsing(["score"]),
  ...overrides,
})

const codes = (input: SetupEvaluationInput): SetupIssueCode[] =>
  evaluateSetup(input).issues.map((issue) => issue.code)

const issueNames = (input: SetupEvaluationInput, code: SetupIssueCode) =>
  evaluateSetup(input).issues.find((issue) => issue.code === code)?.variableNames

describe("evaluateSetup", () => {
  it("has no issues and both derived steps complete when everything is reviewed", () => {
    expect(evaluateSetup(complete())).toEqual({
      issues: [],
      step5Completed: true,
      step6Completed: true,
    })
  })

  describe("extraction", () => {
    it("reports a missing approval and completes neither derived step", () => {
      const result = evaluateSetup(complete({ approvedSnapshotId: null, template: null }))
      expect(result.issues).toEqual([{ code: "extraction.missing", step: 4, variableNames: [] }])
      expect(result.step5Completed).toBe(false)
      expect(result.step6Completed).toBe(false)
    })

    it("treats every variable a template uses as unresolved while nothing is approved", () => {
      const result = evaluateSetup(
        complete({ approvedSnapshotId: null, template: templateUsing(["score", "email"]) })
      )
      expect(result.issues.map((issue) => issue.code)).toEqual([
        "extraction.missing",
        "feedback.missing_variables",
      ])
      expect(
        issueNames(
          complete({ approvedSnapshotId: null, template: templateUsing(["score", "email"]) }),
          "feedback.missing_variables"
        )
      ).toEqual(["email", "score"])
      expect(feedbackWithholdingIssues(result.issues)).toHaveLength(1)
    })

    it("does not withhold a template that uses no variables when nothing is approved", () => {
      const result = evaluateSetup(
        complete({ approvedSnapshotId: null, template: templateUsing([]) })
      )
      expect(result.issues.map((issue) => issue.code)).toEqual(["extraction.missing"])
      expect(feedbackWithholdingIssues(result.issues)).toEqual([])
    })

    it("reports an approved extraction without variables and blocks step 5", () => {
      const result = evaluateSetup(
        complete({ variables: [], codebook: fullCodebook({ entries: [] }) })
      )
      expect(result.issues.map((i) => i.code)).toContain("extraction.no_variables")
      expect(result.step5Completed).toBe(false)
    })
  })

  describe("codebook", () => {
    it("is not reviewed when it does not exist", () => {
      const input = complete({ codebook: null })
      expect(codes(input)).toContain("codebook.not_reviewed")
      expect(evaluateSetup(input).step5Completed).toBe(false)
    })

    it("is not reviewed when it was last saved against another snapshot, even if it covers everything", () => {
      const input = complete({ codebook: fullCodebook({ reviewedSnapshotId: OLDER }) })
      expect(codes(input)).toEqual(["codebook.not_reviewed"])
      expect(evaluateSetup(input).step5Completed).toBe(false)
      expect(evaluateSetup(input).step6Completed).toBe(true)
    })

    it("is not reviewed when it was never stamped", () => {
      expect(codes(complete({ codebook: fullCodebook({ reviewedSnapshotId: null }) }))).toEqual([
        "codebook.not_reviewed",
      ])
    })

    it("lists variables that neither an entry nor a group covers", () => {
      const input = complete({
        codebook: fullCodebook({ entries: [entry("$.score")] }),
        template: templateUsing(["score"]),
      })
      expect(issueNames(input, "codebook.uncovered_variables")).toEqual(["email", "task.rt"])
      expect(evaluateSetup(input).step5Completed).toBe(false)
    })

    it("treats a variable under a group as covered", () => {
      const input = complete({
        codebook: fullCodebook({
          entries: [entry("$.score"), entry("$.email")],
          groups: [{ groupKey: "task", description: "task measures" }],
        }),
      })
      expect(codes(input)).toEqual([])
    })

    it("reports covered variables whose description is blank", () => {
      const input = complete({
        codebook: fullCodebook({
          entries: [entry("$.score"), entry("$.task.rt", { description: "  " }), entry("$.email")],
        }),
      })
      expect(issueNames(input, "codebook.missing_descriptions")).toEqual(["task.rt"])
      expect(issueNames(input, "codebook.uncovered_variables")).toBeUndefined()
      expect(evaluateSetup(input).step5Completed).toBe(false)
    })

    it("accepts a blank entry description when its group has one", () => {
      const input = complete({
        codebook: fullCodebook({
          entries: [entry("$.score"), entry("$.task.rt", { description: null }), entry("$.email")],
          groups: [{ groupKey: "task", description: "task measures" }],
        }),
      })
      expect(codes(input)).toEqual([])
    })

    it("rejects a blank entry description when its group has none either", () => {
      const input = complete({
        codebook: fullCodebook({
          entries: [entry("$.score"), entry("$.task.rt", { description: null }), entry("$.email")],
          groups: [{ groupKey: "task", description: null }],
        }),
      })
      expect(issueNames(input, "codebook.missing_descriptions")).toEqual(["task.rt"])
    })
  })

  describe("feedback template", () => {
    it("is not reviewed when it does not exist", () => {
      const input = complete({ template: null })
      expect(codes(input)).toEqual(["feedback.not_reviewed"])
      expect(evaluateSetup(input).step6Completed).toBe(false)
    })

    it("is not reviewed, but still safe to show, when saved against another snapshot", () => {
      const input = complete({ template: templateUsing(["score"], { reviewedSnapshotId: OLDER }) })
      const result = evaluateSetup(input)
      expect(result.issues.map((i) => i.code)).toEqual(["feedback.not_reviewed"])
      expect(result.step6Completed).toBe(false)
      expect(feedbackWithholdingIssues(result.issues)).toEqual([])
    })

    it("reports variables the approved extraction no longer has", () => {
      const input = complete({ template: templateUsing(["score", "gone.variable"]) })
      expect(issueNames(input, "feedback.missing_variables")).toEqual(["gone.variable"])
      expect(evaluateSetup(input).step6Completed).toBe(false)
      expect(feedbackWithholdingIssues(evaluateSetup(input).issues)).toHaveLength(1)
    })

    it("reports a referenced variable flagged as personal data", () => {
      const input = complete({
        codebook: fullCodebook({
          entries: [entry("$.score"), entry("$.task.rt"), entry("$.email", { personalData: true })],
        }),
        template: templateUsing(["score", "email"]),
      })
      expect(issueNames(input, "feedback.personal_data")).toEqual(["email"])
      expect(evaluateSetup(input).step6Completed).toBe(false)
      expect(feedbackWithholdingIssues(evaluateSetup(input).issues)).toHaveLength(1)
    })

    it("ignores personal data the template does not use", () => {
      const input = complete({
        codebook: fullCodebook({
          entries: [entry("$.score"), entry("$.task.rt"), entry("$.email", { personalData: true })],
        }),
      })
      expect(codes(input)).toEqual([])
    })

    it("reports a referenced variable nobody has described yet", () => {
      const input = complete({
        codebook: fullCodebook({ entries: [entry("$.score"), entry("$.task.rt")] }),
        template: templateUsing(["score", "email"]),
      })
      expect(issueNames(input, "feedback.unreviewed_variables")).toEqual(["email"])
      expect(issueNames(input, "codebook.uncovered_variables")).toEqual(["email"])
      expect(feedbackWithholdingIssues(evaluateSetup(input).issues).map((i) => i.code)).toEqual([
        "feedback.unreviewed_variables",
      ])
    })

    it("keeps serving a template that only uses variables the codebook already covered", () => {
      // A larger pilot added `email`; the codebook has not caught up, but the template avoids it.
      const input = complete({
        codebook: fullCodebook({ entries: [entry("$.score"), entry("$.task.rt")] }),
      })
      const result = evaluateSetup(input)
      expect(result.step5Completed).toBe(false)
      expect(feedbackWithholdingIssues(result.issues)).toEqual([])
    })

    it("treats a variable under a codebook group as reviewed", () => {
      const input = complete({
        codebook: fullCodebook({
          entries: [entry("$.score"), entry("$.email")],
          groups: [{ groupKey: "task", description: "task measures" }],
        }),
        template: templateUsing(["task.rt"]),
      })
      expect(codes(input)).toEqual([])
    })

    it("checks names that only the stored list mentions", () => {
      const input = complete({
        template: {
          reviewedSnapshotId: A,
          content: "No placeholders in the body.",
          requiredVariableNames: ["gone.variable"],
        },
      })
      expect(issueNames(input, "feedback.missing_variables")).toEqual(["gone.variable"])
    })

    it("checks names that only the body mentions when the stored list is malformed", () => {
      const input = complete({
        codebook: fullCodebook({
          entries: [entry("$.score"), entry("$.task.rt"), entry("$.email", { personalData: true })],
        }),
        template: {
          reviewedSnapshotId: A,
          content: "{{ var:email }}",
          requiredVariableNames: null,
        },
      })
      expect(issueNames(input, "feedback.personal_data")).toEqual(["email"])
    })

    it("treats every referenced variable as unreviewed while there is no codebook", () => {
      const input = complete({ codebook: null })
      expect(issueNames(input, "feedback.unreviewed_variables")).toEqual(["score"])
    })
  })

  it("lists variable names in a stable, de-duplicated order", () => {
    const input = complete({
      codebook: fullCodebook({ entries: [] }),
      template: templateUsing(["email", "score", "email"]),
    })
    expect(issueNames(input, "codebook.uncovered_variables")).toEqual(["email", "score", "task.rt"])
    expect(issueNames(input, "feedback.unreviewed_variables")).toEqual(["email", "score"])
  })
})
