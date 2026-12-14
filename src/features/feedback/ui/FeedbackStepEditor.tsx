"use client"

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react"
import { Alert } from "@/src/components/ui/Alert"
import FeedbackFormEditor from "./FeedbackFormEditor"
import { describeSetupIssue } from "@/src/features/studies/domain/setup/setupIssueMessages"
import type { SetupIssue } from "@/src/features/studies/domain/setup/setupIssues"
import type {
  FeedbackFormEditorRef,
  FeedbackPreviewContextClientDto,
  FeedbackTemplateEditorInitial,
  FeedbackTemplateValidation,
} from "../types"

export interface FeedbackStepEditorState {
  disableNext: boolean
  nextTooltip?: string
}

export interface FeedbackStepEditorProps {
  studyId: number
  initialFeedbackTemplate?: FeedbackTemplateEditorInitial | null
  validation: FeedbackTemplateValidation
  /** What keeps the template from completing step 6, including a missing re-review. */
  reviewIssues: SetupIssue[]
  /** Variables that came or went since the template was last saved. */
  changesSinceReview: { added: string[]; removed: string[] } | null
  previewClient: FeedbackPreviewContextClientDto
  feedbackPreviewContextKey: string
  onTemplateSaved?: () => void
  onStepStateChange?: (state: FeedbackStepEditorState) => void
}

const INVALID_TEMPLATE_TOOLTIP =
  "Please fix validation errors in the feedback template before finishing."

const FeedbackStepEditor = forwardRef<FeedbackFormEditorRef, FeedbackStepEditorProps>(
  (
    {
      studyId,
      initialFeedbackTemplate = null,
      validation,
      reviewIssues,
      changesSinceReview,
      previewClient,
      feedbackPreviewContextKey,
      onTemplateSaved,
      onStepStateChange,
    },
    ref
  ) => {
    const feedbackEditorRef = useRef<FeedbackFormEditorRef>(null)
    const [isTemplateValid, setIsTemplateValid] = useState(true)

    const { missingVariableNames, extraVariableNames } = validation
    const validationStatus = validation.status
    const showInvalidKeys =
      validationStatus === "INVALID" &&
      (missingVariableNames.length > 0 || extraVariableNames.length > 0)
    // changesSinceReview is null when the template was never saved: that is the normal
    // first-time setup, which needs no card. The issue still keeps the step incomplete.
    const needsReview =
      changesSinceReview != null &&
      reviewIssues.some((issue) => issue.code === "feedback.not_reviewed")
    // Missing variables are already listed above with the extraction comparison.
    const problems = reviewIssues.filter(
      (issue) =>
        issue.code !== "feedback.not_reviewed" && issue.code !== "feedback.missing_variables"
    )

    useEffect(() => {
      const disableNext = !previewClient.hasPilotData || !isTemplateValid
      const nextTooltip = !previewClient.hasPilotData
        ? "No pilot data found."
        : !isTemplateValid
        ? INVALID_TEMPLATE_TOOLTIP
        : undefined

      onStepStateChange?.({ disableNext, nextTooltip })
    }, [isTemplateValid, onStepStateChange, previewClient.hasPilotData])

    useImperativeHandle(ref, () => ({
      saveTemplate: async (options) => {
        if (!feedbackEditorRef.current) {
          return { ok: false }
        }
        return feedbackEditorRef.current.saveTemplate(options)
      },
      isTemplateSaved: () => feedbackEditorRef.current?.isTemplateSaved() ?? true,
    }))

    if (!previewClient.hasPilotData) {
      return <Alert variant="warning">No pilot data found.</Alert>
    }

    return (
      <>
        {showInvalidKeys && (
          <Alert variant="warning" className="mb-4">
            <div className="space-y-2">
              <p>
                This feedback template no longer matches the latest extraction. Please review and
                save the template again to complete Step 6.
              </p>
              {missingVariableNames.length > 0 && (
                <div>
                  <div className="font-semibold">Missing variables</div>
                  <div className="text-sm">{missingVariableNames.join(", ")}</div>
                </div>
              )}
              {extraVariableNames.length > 0 && (
                <div>
                  <div className="font-semibold">Additional variables</div>
                  <div className="text-sm">{extraVariableNames.join(", ")}</div>
                </div>
              )}
            </div>
          </Alert>
        )}
        {problems.length > 0 && (
          <Alert variant="warning" className="mb-4">
            <ul className="list-disc space-y-1 pl-5 text-sm">
              {problems.map((issue) => (
                <li key={issue.code}>{describeSetupIssue(issue)}</li>
              ))}
            </ul>
          </Alert>
        )}
        {needsReview && (
          <Alert variant="info" className="mb-4">
            <div className="space-y-2">
              <p>
                The extracted variables changed since you last saved this template. Check it and
                finish this step to confirm it still fits.
              </p>
              {changesSinceReview && changesSinceReview.added.length > 0 && (
                <div>
                  <div className="font-semibold">New variables</div>
                  <div className="text-sm">{changesSinceReview.added.join(", ")}</div>
                </div>
              )}
              {changesSinceReview && changesSinceReview.removed.length > 0 && (
                <div>
                  <div className="font-semibold">Variables no longer extracted</div>
                  <div className="text-sm">{changesSinceReview.removed.join(", ")}</div>
                </div>
              )}
            </div>
          </Alert>
        )}
        <FeedbackFormEditor
          ref={feedbackEditorRef}
          initialTemplate={initialFeedbackTemplate}
          studyId={studyId}
          feedbackPreviewContextKey={feedbackPreviewContextKey}
          withinStudyResultId={previewClient.primaryPilotResultId ?? undefined}
          pilotResultCount={previewClient.pilotResultCount}
          variables={previewClient.variables}
          onTemplateSaved={onTemplateSaved}
          onValidationChange={setIsTemplateValid}
          hiddenVariables={previewClient.hiddenVariables}
        />
      </>
    )
  }
)

FeedbackStepEditor.displayName = "FeedbackStepEditor"

export default FeedbackStepEditor
