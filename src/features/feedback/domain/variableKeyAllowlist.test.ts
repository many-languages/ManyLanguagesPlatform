import { describe, expect, it } from "vitest"
import type { EnrichedJatosStudyResult } from "@/src/types/jatos"
import { computeAggregatedAcrossStatsForTemplate } from "./computeAggregatedAcrossStats"
import { toVariableKeyAllowlist } from "./variableKeyAllowlist"

function run(id: number, data: unknown): EnrichedJatosStudyResult {
  return {
    id,
    comment: `participant-${id}`,
    studyState: "FINISHED",
    componentResults: [
      {
        componentId: 1,
        dataContent: JSON.stringify(data),
        parsedData: data,
        detectedFormat: { format: "json" },
      },
    ],
  } as unknown as EnrichedJatosStudyResult
}

describe("toVariableKeyAllowlist", () => {
  it("treats undefined as 'no allowlist supplied' (unrestricted)", () => {
    expect(toVariableKeyAllowlist(undefined)).toBeUndefined()
  })

  it("treats an empty array as an empty allowlist, not as unrestricted", () => {
    const allowlist = toVariableKeyAllowlist([])
    expect(allowlist).toBeInstanceOf(Set)
    expect(allowlist?.size).toBe(0)
  })

  it("keeps the given keys", () => {
    expect([...(toVariableKeyAllowlist(["$.a", "$.b"]) ?? [])]).toEqual(["$.a", "$.b"])
  })
})

describe("computeAggregatedAcrossStatsForTemplate allowlist scoping", () => {
  // `scoreB` only exists for participants who took a branch the pilot never showed.
  const cohort = [run(1, { scoreA: 7 }), run(2, { scoreB: 9 }), run(3, { scoreB: 3 })]
  const template = "{{ stat:scoreB.count:across }} / {{ stat:scoreB.avg:across }}"

  it("reads nothing when the allowlist is empty", () => {
    const stats = computeAggregatedAcrossStatsForTemplate(cohort, template, [])
    expect(Object.values(stats)).toEqual(["0", ""])
  })

  it("reads the variable once it is on the allowlist (control)", () => {
    const stats = computeAggregatedAcrossStatsForTemplate(cohort, template, ["$.scoreB"])
    expect(Object.values(stats)).toEqual(["2", "6"])
  })
})
