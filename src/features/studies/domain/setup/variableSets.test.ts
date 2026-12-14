import { describe, expect, it } from "vitest"
import { diffVariables, sameVariableSet, variableSetFingerprint } from "./variableSets"

const v = (variableKey: string, type = "number") => ({ variableKey, type })

describe("variable sets", () => {
  it("ignores order", () => {
    expect(sameVariableSet([v("$.a"), v("$.b")], [v("$.b"), v("$.a")])).toBe(true)
  })

  it("ignores everything except key and type", () => {
    const withExtras = [{ ...v("$.a"), occurrences: 50, examples: [1, 2, 3] }]
    const withOtherExtras = [{ ...v("$.a"), occurrences: 1 }]
    expect(sameVariableSet(withExtras, withOtherExtras)).toBe(true)
  })

  it("tells sets apart when a variable is added, removed or changes type", () => {
    expect(sameVariableSet([v("$.a")], [v("$.a"), v("$.b")])).toBe(false)
    expect(sameVariableSet([v("$.a"), v("$.b")], [v("$.a")])).toBe(false)
    expect(sameVariableSet([v("$.a", "number")], [v("$.a", "string")])).toBe(false)
  })

  it("does not confuse keys that concatenate to the same text", () => {
    expect(variableSetFingerprint([v("$.ab", "c")])).not.toBe(
      variableSetFingerprint([v("$.a", "bc")])
    )
    expect(sameVariableSet([v("$.a"), v("$.b")], [v("$.a$.b")])).toBe(false)
  })

  it("treats two empty sets as the same", () => {
    expect(sameVariableSet([], [])).toBe(true)
  })

  it("reports which variables were added and removed, by DSL name", () => {
    const variable = (variableKey: string, dslKey: string) => ({ variableKey, dslKey })
    expect(
      diffVariables(
        [variable("$.a", "a"), variable("$.b", "b")],
        [variable("$.b", "b"), variable("$.d", "x.d"), variable("$.c", "c")]
      )
    ).toEqual({ added: ["c", "x.d"], removed: ["a"] })
  })

  it("reports nothing when the variables are the same", () => {
    const variables = [{ variableKey: "$.a", dslKey: "a" }]
    expect(diffVariables(variables, variables)).toEqual({ added: [], removed: [] })
  })
})
