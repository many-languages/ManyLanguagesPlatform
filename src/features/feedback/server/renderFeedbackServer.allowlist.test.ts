import { describe, expect, it } from "vitest"
import type { EnrichedJatosStudyResult } from "@/src/types/jatos"
import { extractRequiredVariableNames } from "@/src/features/feedback/domain/requiredVariableNames"
import {
  renderStaticFeedbackMarkdown,
  renderStaticFeedbackMarkdownForPersistedTemplate,
} from "./renderFeedbackServer"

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

// The pilot only ever showed branch A, so the approved snapshot knows `scoreA` but not the
// branch-B variables below.
const branchA = run(1, { scoreA: 7 })
const branchB = run(2, { scoreB: 9, followUp: { email: "jane@example.org" } })

function renderPersisted(
  templateContent: string,
  variableKeysAllowlist: string[],
  enrichedResult: EnrichedJatosStudyResult,
  cohortEnrichedResults?: EnrichedJatosStudyResult[]
): string {
  return renderStaticFeedbackMarkdownForPersistedTemplate({
    templateContent,
    requiredVariableNames: extractRequiredVariableNames(templateContent),
    variableKeysAllowlist,
    enrichedResult,
    cohortEnrichedResults,
  })
}

describe("persisted feedback render: variable allowlist is fail-closed", () => {
  it("does not render a variable that is missing from the snapshot when the allowlist is empty", () => {
    // Template references only variables the snapshot lacks, so it resolves to an empty allowlist.
    const out = renderPersisted("Email: [{{ var:followUp.email }}]", [], branchB)
    expect(out).toBe("Email: []")
    expect(out).not.toContain("jane@example.org")
  })

  it("does not aggregate a missing-from-snapshot variable across participants when the allowlist is empty", () => {
    const template = "Others: {{ stat:scoreB.count:across }}"
    const cohort = [branchA, branchB]

    expect(renderPersisted(template, [], branchA, cohort)).toBe("Others: 0")
    // control: the same template does read it once the snapshot knows the variable
    expect(renderPersisted(template, ["$.scoreB"], branchA, cohort)).toBe("Others: 1")
  })

  it("still renders allowlisted variables", () => {
    expect(renderPersisted("Score: {{ var:scoreA }}", ["$.scoreA"], branchA)).toBe("Score: 7")
  })

  it("only renders the allowlisted part of a template that mixes known and unknown variables", () => {
    const out = renderPersisted(
      "{{ var:scoreB }} / {{ var:followUp.email }} / {{ var:scoreA }}",
      ["$.scoreA"],
      run(3, { scoreA: 7, scoreB: 9, followUp: { email: "jane@example.org" } })
    )
    expect(out).toBe(" /  / 7")
  })
})

describe("renderStaticFeedbackMarkdown without an allowlist", () => {
  it("stays unrestricted when no allowlist is supplied at all", () => {
    const templateContent = "Email: {{ var:followUp.email }}"
    const out = renderStaticFeedbackMarkdown({
      templateContent,
      requiredVariableNames: extractRequiredVariableNames(templateContent),
      enrichedResult: branchB,
    })
    expect(out).toBe("Email: jane@example.org")
  })
})
