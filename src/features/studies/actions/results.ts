"use server"

import { revalidatePath } from "next/cache"
import { getBlitzContext } from "@/src/app/blitz-server"
import {
  getEnrichedResultsForResearcher,
  downloadAllResultsForResearcher,
  type DownloadPayload,
} from "@/src/lib/jatos/jatosAccessService"
import { isJatosMappedError, mapJatosErrorToUserMessage } from "@/src/lib/jatos/errors"
import { DOWNLOADS_BLOCKED_BY_SETUP_MESSAGE } from "../domain/setup/setupMessages"
import { isStudySetupComplete } from "../server/studySetupStatus"
import { verifyResearcherStudyAccess } from "../server/verifyResearcherStudyAccess"
import type { ResearcherRawResultInspectorPayload } from "../types"

export async function downloadResultsAction(
  studyId: number
): Promise<{ success: true; payload: DownloadPayload } | { success: false; error: string }> {
  try {
    const { session } = await getBlitzContext()
    const userId = session.userId
    if (userId == null) {
      return { success: false, error: "Not authenticated" }
    }

    // Downloads are held back while setup is incomplete, so a researcher whose study lost its
    // codebook or feedback review has to deal with that first. Access is verified before the
    // setup state is revealed.
    await verifyResearcherStudyAccess(studyId, userId)
    if (!(await isStudySetupComplete(studyId))) {
      return { success: false, error: DOWNLOADS_BLOCKED_BY_SETUP_MESSAGE }
    }

    const payload = await downloadAllResultsForResearcher({ studyId, userId })
    return { success: true, payload }
  } catch (error) {
    if (!isJatosMappedError(error)) {
      console.error("[downloadResultsAction]", { studyId, error })
    }
    return {
      success: false,
      error: mapJatosErrorToUserMessage(error),
    }
  }
}

export async function refetchEnrichedResultsAction(input: {
  jatosStudyId: number
  studyId: number
}): Promise<
  { success: true; data: ResearcherRawResultInspectorPayload } | { success: false; error: string }
> {
  try {
    const { jatosStudyId, studyId } = input
    const { session } = await getBlitzContext()
    const userId = session.userId
    if (userId == null) {
      return { success: false, error: "Not authenticated" }
    }

    const enriched = await getEnrichedResultsForResearcher({ studyId, userId, jatosStudyId })

    revalidatePath(`/studies/${studyId}`)

    return { success: true, data: { enrichedResults: enriched } }
  } catch (error) {
    if (!isJatosMappedError(error)) {
      console.error("[refetchEnrichedResultsAction]", {
        studyId: input.studyId,
        jatosStudyId: input.jatosStudyId,
        error,
      })
    }
    return {
      success: false,
      error: mapJatosErrorToUserMessage(error),
    }
  }
}
