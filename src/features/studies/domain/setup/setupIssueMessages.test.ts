import { describe, expect, it } from "vitest"
import { describeSetupIssue, formatVariableNames } from "./setupIssueMessages"
import { SETUP_ISSUE_CODES, type SetupIssue } from "./setupIssues"

describe("setup issue messages", () => {
  it("has a message for every issue code, and none is empty", () => {
    for (const code of SETUP_ISSUE_CODES) {
      const issue: SetupIssue = { code, step: 5, variableNames: ["a", "b"] }
      expect(describeSetupIssue(issue).trim().length).toBeGreaterThan(0)
    }
  })

  it("names the variables an issue is about", () => {
    const message = describeSetupIssue({
      code: "feedback.personal_data",
      step: 6,
      variableNames: ["email", "age"],
    })
    expect(message).toContain("email, age")
  })

  it("shortens a long list of variables", () => {
    const names = ["a", "b", "c", "d", "e", "f", "g"]
    expect(formatVariableNames(names)).toBe("a, b, c, d, e and 2 more")
    expect(formatVariableNames(names.slice(0, 5))).toBe("a, b, c, d, e")
  })
})
