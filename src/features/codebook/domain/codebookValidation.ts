export type CodebookValidationStatus = "VALID" | "INVALID" | "NO_CODEBOOK" | "NO_EXTRACTION" | null

export type CodebookValidationSnapshot = {
  status?: CodebookValidationStatus
  missingKeys?: string[] | null
  extraKeys?: string[] | null
  /** Snapshot the codebook was last saved against; null when it was never reviewed. */
  reviewedSnapshotId?: number | null
  /** What changed between that snapshot and the approved one, when they differ. */
  changesSinceReview?: { added: string[]; removed: string[] } | null
} | null

export type CodebookInvalidKeysAlert = {
  kind: "invalidKeys"
  variant: "warning"
  missingKeys: string[]
  extraKeys: string[]
}

export type CodebookNotReviewedAlert = {
  kind: "notReviewed"
  variant: "info"
  /** DSL names of variables that appeared since the last review. */
  added: string[]
  /** DSL names of variables that disappeared since the last review. */
  removed: string[]
}

export type CodebookValidationAlert = CodebookInvalidKeysAlert | CodebookNotReviewedAlert

function normalizeKeyList(keys: string[] | null | undefined): string[] {
  return Array.isArray(keys) ? keys : []
}

export function getCodebookValidationAlerts(params: {
  codebook: CodebookValidationSnapshot
  approvedExtractionId: number | null
}): CodebookValidationAlert[] {
  const { codebook, approvedExtractionId } = params
  const alerts: CodebookValidationAlert[] = []

  const missingKeys = normalizeKeyList(codebook?.missingKeys)
  const extraKeys = normalizeKeyList(codebook?.extraKeys)
  const validationStatus = codebook?.status ?? null

  if (validationStatus === "INVALID" && (missingKeys.length > 0 || extraKeys.length > 0)) {
    alerts.push({
      kind: "invalidKeys",
      variant: "warning",
      missingKeys,
      extraKeys,
    })
  }

  // Every variable has an entry, but the codebook was last saved for different variables (a
  // changed build, or more pilot runs that found new ones under a group). Saving confirms it.
  // A codebook that was never saved is the normal first-time setup, so it gets no card.
  if (
    codebook &&
    validationStatus !== "INVALID" &&
    approvedExtractionId !== null &&
    codebook.reviewedSnapshotId != null &&
    codebook.reviewedSnapshotId !== approvedExtractionId
  ) {
    alerts.push({
      kind: "notReviewed",
      variant: "info",
      added: codebook.changesSinceReview?.added ?? [],
      removed: codebook.changesSinceReview?.removed ?? [],
    })
  }

  return alerts
}
