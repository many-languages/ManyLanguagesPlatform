import { beforeEach, describe, expect, it, vi } from "vitest"
import { JatosForbiddenError } from "@/src/lib/jatos/errors"

const mocks = vi.hoisted(() => ({
  getBlitzContext: vi.fn(),
  getEnrichedResultsForResearcher: vi.fn(),
  downloadAllResultsForResearcher: vi.fn(),
  revalidatePath: vi.fn(),
  verifyResearcherStudyAccess: vi.fn(),
  isStudySetupComplete: vi.fn(),
}))

vi.mock("@/src/app/blitz-server", () => ({
  getBlitzContext: mocks.getBlitzContext,
}))

vi.mock("next/cache", () => ({
  revalidatePath: mocks.revalidatePath,
}))

vi.mock("@/src/lib/jatos/jatosAccessService", () => ({
  getEnrichedResultsForResearcher: mocks.getEnrichedResultsForResearcher,
  downloadAllResultsForResearcher: mocks.downloadAllResultsForResearcher,
}))

vi.mock("../server/verifyResearcherStudyAccess", () => ({
  verifyResearcherStudyAccess: mocks.verifyResearcherStudyAccess,
}))

vi.mock("../server/studySetupStatus", () => ({
  isStudySetupComplete: mocks.isStudySetupComplete,
}))

import { downloadResultsAction, refetchEnrichedResultsAction } from "./results"
import { DOWNLOADS_BLOCKED_BY_SETUP_MESSAGE } from "../domain/setup/setupMessages"

describe("downloadResultsAction", () => {
  const payload = { filename: "results.zip", mimeType: "application/zip", base64: "AAAA" }

  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getBlitzContext.mockResolvedValue({ session: { userId: 42 } })
    mocks.verifyResearcherStudyAccess.mockResolvedValue(undefined)
    mocks.isStudySetupComplete.mockResolvedValue(true)
    mocks.downloadAllResultsForResearcher.mockResolvedValue(payload)
  })

  it("downloads once setup is complete", async () => {
    await expect(downloadResultsAction(3)).resolves.toEqual({ success: true, payload })
    expect(mocks.downloadAllResultsForResearcher).toHaveBeenCalledWith({ studyId: 3, userId: 42 })
  })

  it("refuses while setup is incomplete, without asking JATOS for anything", async () => {
    mocks.isStudySetupComplete.mockResolvedValue(false)

    await expect(downloadResultsAction(3)).resolves.toEqual({
      success: false,
      error: DOWNLOADS_BLOCKED_BY_SETUP_MESSAGE,
    })
    expect(mocks.downloadAllResultsForResearcher).not.toHaveBeenCalled()
  })

  it("checks access before revealing anything about the setup state", async () => {
    mocks.verifyResearcherStudyAccess.mockRejectedValue(new Error("not a researcher of this study"))
    vi.spyOn(console, "error").mockImplementation(() => {})

    const result = await downloadResultsAction(3)

    expect(result.success).toBe(false)
    expect(mocks.isStudySetupComplete).not.toHaveBeenCalled()
    expect(mocks.downloadAllResultsForResearcher).not.toHaveBeenCalled()
  })

  it("does not download for a signed-out user", async () => {
    mocks.getBlitzContext.mockResolvedValue({ session: { userId: null } })

    await expect(downloadResultsAction(3)).resolves.toEqual({
      success: false,
      error: "Not authenticated",
    })
    expect(mocks.downloadAllResultsForResearcher).not.toHaveBeenCalled()
  })
})

describe("refetchEnrichedResultsAction", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("does not fetch raw results when the user is not authenticated", async () => {
    mocks.getBlitzContext.mockResolvedValue({ session: { userId: null } })

    const result = await refetchEnrichedResultsAction({ studyId: 3, jatosStudyId: 7 })

    expect(result).toEqual({ success: false, error: "Not authenticated" })
    expect(mocks.getEnrichedResultsForResearcher).not.toHaveBeenCalled()
    expect(mocks.revalidatePath).not.toHaveBeenCalled()
  })

  it("passes both platform study ID and JATOS study ID to the authorized service", async () => {
    const enrichedResults = [{ id: 11, componentResults: [] }]
    mocks.getBlitzContext.mockResolvedValue({ session: { userId: 42 } })
    mocks.getEnrichedResultsForResearcher.mockResolvedValue(enrichedResults)

    const result = await refetchEnrichedResultsAction({ studyId: 3, jatosStudyId: 7 })

    expect(mocks.getEnrichedResultsForResearcher).toHaveBeenCalledWith({
      studyId: 3,
      userId: 42,
      jatosStudyId: 7,
    })
    expect(mocks.revalidatePath).toHaveBeenCalledWith("/studies/3")
    expect(result).toEqual({ success: true, data: { enrichedResults } })
  })

  it("uses the structured JATOS error mapper for user-facing errors", async () => {
    mocks.getBlitzContext.mockResolvedValue({ session: { userId: 42 } })
    mocks.getEnrichedResultsForResearcher.mockRejectedValue(
      new JatosForbiddenError("raw JATOS permission detail")
    )

    const result = await refetchEnrichedResultsAction({ studyId: 3, jatosStudyId: 7 })

    expect(result).toEqual({
      success: false,
      error: "You don't have permission for this action.",
    })
  })
})
