import { cache } from "react"
import db from "db"
import { evaluateStudySetup, loadVariableChangesSinceReview } from "@/src/features/studies/services"
import type { SetupIssue } from "@/src/features/studies/domain/setup/setupIssues"
import { getFeedbackTemplateRsc } from "./getFeedbackTemplate"
import { computeFeedbackTemplateValidation } from "./computeFeedbackTemplateValidation"
import { loadFeedbackPreviewContext } from "./loadFeedbackPreviewContext"
import type {
  FeedbackPreviewContextClientDto,
  FeedbackTemplateEditorInitial,
  FeedbackTemplateValidation,
} from "../types"

export type FeedbackStep6Data =
  | { kind: "error"; message: string }
  | {
      kind: "ok"
      initialFeedbackTemplate: FeedbackTemplateEditorInitial | null
      validation: FeedbackTemplateValidation
      /** What keeps the template from completing step 6, including a missing re-review. */
      reviewIssues: SetupIssue[]
      /** Variables that came or went since the template was last saved; null if none or unknown. */
      changesSinceReview: { added: string[]; removed: string[] } | null
      previewClient: FeedbackPreviewContextClientDto
      feedbackPreviewContextKey: string
    }

/**
 * Public Step 6 server loader used by the studies setup route.
 * Keeps feedback-specific preview/template orchestration inside the feedback feature.
 */
export const getFeedbackStep6DataRsc = cache(
  async (studyId: number): Promise<FeedbackStep6Data> => {
    const previewLoad = await loadFeedbackPreviewContext(studyId)
    if (previewLoad.kind === "error") {
      return { kind: "error", message: previewLoad.message }
    }

    const [initialFeedbackTemplate, validation, evaluation, templateRow] = await Promise.all([
      getFeedbackTemplateRsc(studyId),
      computeFeedbackTemplateValidation(studyId),
      evaluateStudySetup(studyId),
      db.feedbackTemplate.findUnique({
        where: { studyId },
        select: { reviewedSnapshotId: true },
      }),
    ])
    const changesSinceReview = await loadVariableChangesSinceReview(
      templateRow?.reviewedSnapshotId ?? null,
      evaluation.approvedSnapshotId
    )

    return {
      kind: "ok",
      initialFeedbackTemplate,
      validation,
      reviewIssues: evaluation.issues.filter((issue) => issue.step === 6),
      changesSinceReview,
      previewClient: previewLoad.client,
      feedbackPreviewContextKey: previewLoad.contextKey,
    }
  }
)
