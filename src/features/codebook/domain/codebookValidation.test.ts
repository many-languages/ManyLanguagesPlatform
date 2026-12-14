import { describe, expect, it } from "vitest"
import { getCodebookValidationAlerts } from "./codebookValidation"

describe("getCodebookValidationAlerts", () => {
  it("returns invalid keys alert when status is INVALID and keys are present", () => {
    const alerts = getCodebookValidationAlerts({
      codebook: {
        status: "INVALID",
        missingKeys: ["a", "b"],
        extraKeys: ["c"],
      },
      approvedExtractionId: null,
    })

    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toMatchObject({
      kind: "invalidKeys",
      variant: "warning",
      missingKeys: ["a", "b"],
      extraKeys: ["c"],
    })
  })

  it("omits invalid keys alert when INVALID but no key lists", () => {
    const alerts = getCodebookValidationAlerts({
      codebook: { status: "INVALID", missingKeys: [], extraKeys: [] },
      approvedExtractionId: null,
    })

    expect(alerts).toHaveLength(0)
  })

  it("asks for a review when the codebook was saved against another snapshot", () => {
    const alerts = getCodebookValidationAlerts({
      codebook: {
        status: "VALID",
        reviewedSnapshotId: 4,
        changesSinceReview: { added: ["followUp.email"], removed: ["old.rt"] },
      },
      approvedExtractionId: 5,
    })

    expect(alerts).toEqual([
      {
        kind: "notReviewed",
        variant: "info",
        added: ["followUp.email"],
        removed: ["old.rt"],
      },
    ])
  })

  it("stays quiet when the codebook was never saved against any snapshot (first-time setup)", () => {
    const alerts = getCodebookValidationAlerts({
      codebook: { status: "VALID", reviewedSnapshotId: null },
      approvedExtractionId: 5,
    })

    expect(alerts).toEqual([])
  })

  it("stays quiet when the codebook was saved against the approved snapshot", () => {
    const alerts = getCodebookValidationAlerts({
      codebook: { status: "VALID", reviewedSnapshotId: 5 },
      approvedExtractionId: 5,
    })

    expect(alerts).toEqual([])
  })

  it("stays quiet when there is no codebook yet or nothing is approved", () => {
    expect(getCodebookValidationAlerts({ codebook: null, approvedExtractionId: 5 })).toEqual([])
    expect(
      getCodebookValidationAlerts({
        codebook: { status: "NO_EXTRACTION", reviewedSnapshotId: null },
        approvedExtractionId: null,
      })
    ).toEqual([])
  })

  it("shows only the invalid keys alert when the status is INVALID", () => {
    const alerts = getCodebookValidationAlerts({
      codebook: {
        status: "INVALID",
        missingKeys: ["x"],
        extraKeys: [],
        reviewedSnapshotId: 1,
      },
      approvedExtractionId: 1,
    })

    expect(alerts.map((a) => a.kind)).toEqual(["invalidKeys"])
  })

  it("normalizes non-array missingKeys and extraKeys", () => {
    const alerts = getCodebookValidationAlerts({
      codebook: {
        status: "INVALID",
        missingKeys: null,
        extraKeys: undefined,
      },
      approvedExtractionId: null,
    })

    expect(alerts).toHaveLength(0)
  })
})
