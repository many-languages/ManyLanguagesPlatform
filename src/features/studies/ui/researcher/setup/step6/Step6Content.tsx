"use client"

import { useRouter } from "next/navigation"
import type { Route } from "next"
import { useRef, useState } from "react"

import { toast } from "react-hot-toast"
import StepNavigation from "../StepNavigation"
import {
  default as FeedbackStepEditor,
  type FeedbackStepEditorState,
} from "@/src/features/feedback/ui/FeedbackStepEditor"
import type {
  FeedbackPreviewContextClientDto,
  FeedbackFormEditorRef,
  FeedbackTemplateEditorInitial,
  FeedbackTemplateValidation,
} from "@/src/features/feedback/types"
import { studyPath } from "../../../../domain/setup/setupRoutes"
import { getSetupCompletionAction } from "../../../../actions/getSetupCompletionAction"
import type { SetupIssue } from "../../../../domain/setup/setupIssues"
import type { StudyWithRelations } from "../../../../types"

interface Step6ContentProps {
  initialFeedbackTemplate?: FeedbackTemplateEditorInitial | null
  validation: FeedbackTemplateValidation
  /** What keeps the template from completing step 6, including a missing re-review. */
  reviewIssues: SetupIssue[]
  /** Variables that came or went since the template was last saved. */
  changesSinceReview: { added: string[]; removed: string[] } | null
  /** UI-safe metadata for pilot selection; no enriched JATOS payloads. */
  previewClient: FeedbackPreviewContextClientDto
  /** Empty when preview context was not stored (no pilots). */
  feedbackPreviewContextKey: string
  study: StudyWithRelations
}

export default function Step6Content({
  initialFeedbackTemplate = null,
  validation,
  reviewIssues,
  changesSinceReview,
  previewClient,
  feedbackPreviewContextKey,
  study,
}: Step6ContentProps) {
  const router = useRouter()
  const studyId = study.id
  const feedbackEditorRef = useRef<FeedbackFormEditorRef>(null)
  const [stepState, setStepState] = useState<FeedbackStepEditorState>({
    disableNext: !previewClient.hasPilotData,
    nextTooltip: previewClient.hasPilotData ? undefined : "No pilot data found.",
  })

  const handleFinish = async () => {
    let setupCompleteFromServer: boolean

    if (feedbackEditorRef.current) {
      // A template that is unchanged but was last saved for other variables has to be saved again:
      // the save is what records that the researcher looked at it against the current ones.
      const needsReviewSave = reviewIssues.some((issue) => issue.code === "feedback.not_reviewed")
      const editorIsDirty = !feedbackEditorRef.current.isTemplateSaved()
      if (editorIsDirty || needsReviewSave) {
        const saveResult = await feedbackEditorRef.current.saveTemplate({
          silentSuccessToast: true,
        })
        if (!saveResult.ok) {
          return
        }
        setupCompleteFromServer = saveResult.setupComplete
      } else {
        const { setupComplete } = await getSetupCompletionAction(studyId)
        setupCompleteFromServer = setupComplete
      }
    } else {
      const { setupComplete } = await getSetupCompletionAction(studyId)
      setupCompleteFromServer = setupComplete
    }

    router.replace(studyPath(studyId) as Route)

    if (setupCompleteFromServer) {
      const isApproved = study.adminApproved === true
      toast.success(
        isApproved
          ? "Setup complete! You can launch your study when ready."
          : "Setup complete. Your study is pending admin approval."
      )
    }
  }

  return (
    <>
      <FeedbackStepEditor
        ref={feedbackEditorRef}
        studyId={studyId}
        initialFeedbackTemplate={initialFeedbackTemplate}
        validation={validation}
        reviewIssues={reviewIssues}
        changesSinceReview={changesSinceReview}
        previewClient={previewClient}
        feedbackPreviewContextKey={feedbackPreviewContextKey}
        onTemplateSaved={() => {
          // Refresh to get updated study data (step6Completed will be updated)
          router.refresh()
        }}
        onStepStateChange={setStepState}
      />
      <StepNavigation
        studyId={studyId}
        prev="step5"
        next="study"
        nextLabel="Finish Setup"
        onNext={handleFinish}
        disableNext={stepState.disableNext}
        nextTooltip={stepState.nextTooltip}
      />
    </>
  )
}
