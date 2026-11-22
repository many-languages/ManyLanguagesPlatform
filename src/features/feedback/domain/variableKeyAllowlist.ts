/**
 * Turns a `variableKeysAllowlist` (`StudyVariable.variableKey` values) into the `Set` the
 * extraction walker filters on.
 *
 * - `undefined`: no allowlist was supplied, extraction is unrestricted. Only for callers that have
 *   no approved snapshot to scope to; persisted-template and participant paths always pass an array.
 * - any array, including `[]`: authoritative. Only those keys are extracted, and `[]` extracts
 *   nothing.
 *
 * An empty array must never widen extraction. It is what a template resolves to when it only
 * references variables the approved snapshot does not contain, for example keys that first showed
 * up in participant data after the pilot. Those variables were never reviewed in the codebook (so
 * never checked against the personal-data policy) and must not reach a feedback page.
 */
export function toVariableKeyAllowlist(
  keys: readonly string[] | undefined
): Set<string> | undefined {
  return keys === undefined ? undefined : new Set(keys)
}
