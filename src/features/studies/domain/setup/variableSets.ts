export type VariableIdentity = { variableKey: string; type: string }

/**
 * Order-independent identity of the variables an extraction produced. Two snapshots with the same
 * fingerprint offer the researcher exactly the same variables to describe and to use in feedback.
 * Occurrence counts and examples are deliberately left out: more pilot runs do not change what
 * the researcher has to review.
 */
export function variableSetFingerprint(variables: readonly VariableIdentity[]): string {
  return variables
    .map((variable) => `${variable.variableKey}\u0000${variable.type}`)
    .sort()
    .join("\u0001")
}

export function sameVariableSet(
  a: readonly VariableIdentity[],
  b: readonly VariableIdentity[]
): boolean {
  return variableSetFingerprint(a) === variableSetFingerprint(b)
}

/** DSL names of the variables present in `next` but not in `previous`, and the other way around. */
export function diffVariables(
  previous: readonly { variableKey: string; dslKey: string }[],
  next: readonly { variableKey: string; dslKey: string }[]
): { added: string[]; removed: string[] } {
  const previousKeys = new Set(previous.map((variable) => variable.variableKey))
  const nextKeys = new Set(next.map((variable) => variable.variableKey))
  const names = (
    variables: readonly { variableKey: string; dslKey: string }[],
    without: Set<string>
  ) =>
    [...new Set(variables.filter((v) => !without.has(v.variableKey)).map((v) => v.dslKey))].sort()
  return { added: names(next, previousKeys), removed: names(previous, nextKeys) }
}
