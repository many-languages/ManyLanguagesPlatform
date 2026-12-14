import { diffVariables } from "./variableSets"

export type ExtractionDrift = {
  /** The pilot runs available now differ from the ones the approved extraction was built from. */
  pilotRunsChanged: boolean
  /** DSL names of variables the current pilot runs have that the approved extraction lacks. */
  added: string[]
  /** DSL names of variables the approved extraction has that the current pilot runs lack. */
  removed: string[]
  /**
   * The current extraction was available to compare. When false, `added`, `removed` and
   * `variablesChanged` are unknown, not empty: nothing can be said about them yet.
   */
  variablesKnown: boolean
  /** Approving again would change which variables the researcher has to review. */
  variablesChanged: boolean
}

function sameIds(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false
  const sortedA = [...a].sort((x, y) => x - y)
  const sortedB = [...b].sort((x, y) => x - y)
  return sortedA.every((id, index) => id === sortedB[index])
}

/**
 * Compares what the pilot runs would extract now with the extraction approved earlier, so Step 4
 * can offer to approve again and say what that changes.
 *
 * An approved extraction without a stored run list (older data) counts as unchanged, so those
 * studies are not asked to approve again for no visible reason. Variables are only compared when
 * the current extraction is known.
 */
export function describeExtractionDrift(input: {
  approvedRunIds: readonly number[] | null
  approvedVariables: readonly { variableKey: string; dslKey: string }[]
  currentRunIds: readonly number[]
  currentVariables: readonly { variableKey: string; dslKey: string }[] | null
}): ExtractionDrift {
  const pilotRunsChanged =
    input.approvedRunIds !== null && !sameIds(input.approvedRunIds, input.currentRunIds)

  const { added, removed } = input.currentVariables
    ? diffVariables(input.approvedVariables, input.currentVariables)
    : { added: [], removed: [] }

  return {
    pilotRunsChanged,
    added,
    removed,
    variablesKnown: input.currentVariables !== null,
    variablesChanged: added.length > 0 || removed.length > 0,
  }
}
