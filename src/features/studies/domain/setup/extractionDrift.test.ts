import { describe, expect, it } from "vitest"
import { describeExtractionDrift } from "./extractionDrift"

const v = (variableKey: string, dslKey = variableKey.replace("$.", "")) => ({ variableKey, dslKey })

describe("describeExtractionDrift", () => {
  const approved = [v("$.score"), v("$.task.rt")]

  it("sees no drift when the same runs produce the same variables", () => {
    expect(
      describeExtractionDrift({
        approvedRunIds: [3, 1, 2],
        approvedVariables: approved,
        currentRunIds: [1, 2, 3],
        currentVariables: approved,
      })
    ).toEqual({
      pilotRunsChanged: false,
      added: [],
      removed: [],
      variablesKnown: true,
      variablesChanged: false,
    })
  })

  it("sees new runs that add no variables as a change that needs no review", () => {
    expect(
      describeExtractionDrift({
        approvedRunIds: [1],
        approvedVariables: approved,
        currentRunIds: [1, 2],
        currentVariables: approved,
      })
    ).toEqual({
      pilotRunsChanged: true,
      added: [],
      removed: [],
      variablesKnown: true,
      variablesChanged: false,
    })
  })

  it("lists variables that a new branch added", () => {
    const result = describeExtractionDrift({
      approvedRunIds: [1],
      approvedVariables: approved,
      currentRunIds: [1, 2],
      currentVariables: [...approved, v("$.followUp.email")],
    })
    expect(result).toMatchObject({
      pilotRunsChanged: true,
      added: ["followUp.email"],
      removed: [],
      variablesChanged: true,
    })
  })

  it("lists variables that are gone", () => {
    const result = describeExtractionDrift({
      approvedRunIds: [1, 2],
      approvedVariables: approved,
      currentRunIds: [1],
      currentVariables: [v("$.score")],
    })
    expect(result).toMatchObject({ removed: ["task.rt"], variablesChanged: true })
  })

  it("does not ask studies with an unknown run list to approve again", () => {
    expect(
      describeExtractionDrift({
        approvedRunIds: null,
        approvedVariables: approved,
        currentRunIds: [1, 2],
        currentVariables: approved,
      }).pilotRunsChanged
    ).toBe(false)
  })

  it("does not compare variables before the current extraction is known", () => {
    expect(
      describeExtractionDrift({
        approvedRunIds: [1],
        approvedVariables: approved,
        currentRunIds: [1, 2],
        currentVariables: null,
      })
    ).toEqual({
      pilotRunsChanged: true,
      added: [],
      removed: [],
      variablesKnown: false,
      variablesChanged: false,
    })
  })
})
