"use client"

import { Route } from "next"
import Link from "next/link"
import { useRouter } from "next/navigation"
import Card from "@/src/components/ui/Card"
import StepIndicator from "./StepIndicator"
import { Alert } from "@/src/components/ui/Alert"
import { NavigationButton } from "@/src/components/ui/NavigationButton"
import {
  getNextSetupStepUrl,
  getSetupProgress,
  type StudyWithMinimalRelations,
} from "../../../domain/setup/setupStatus"
import { describeSetupIssue } from "../../../domain/setup/setupIssueMessages"
import { feedbackWithholdingIssues, type SetupIssue } from "../../../domain/setup/setupIssues"
import { studySetupStepPath } from "../../../domain/setup/setupRoutes"
import { ARCHIVED_STUDY_CANNOT_EDIT_MESSAGE } from "../../../domain/studyEditability"

interface SetupProgressCardProps {
  study: StudyWithMinimalRelations
  /** When false, setup navigation and “Continue Setup” are disabled (e.g. archived study). */
  canEditStudySetup?: boolean
  /** What keeps setup from being complete, from `evaluateStudySetup`. */
  issues?: SetupIssue[]
  /** True while the study is open for participants, which is when an incomplete setup has effects. */
  isLive?: boolean
}

export default function SetupProgressCard({
  study,
  canEditStudySetup = true,
  issues = [],
  isLive = false,
}: SetupProgressCardProps) {
  const router = useRouter()
  const studyId = study.id
  if (studyId == null) {
    return null
  }
  const progress = getSetupProgress(study)
  const { completedStepsList, incompleteStep, isComplete } = progress

  // Until the extraction is approved the researcher is simply working through the steps in order.
  // After that, what is left is a list of specific things to fix, which can reopen earlier steps.
  const extractionApproved = !issues.some((issue) => issue.code === "extraction.missing")
  const showIssueList = !isComplete && extractionApproved && issues.length > 0
  const attentionSteps = showIssueList ? [...new Set(issues.map((issue) => issue.step))] : []
  const feedbackWithheld = feedbackWithholdingIssues(issues).length > 0

  const handleStepClick = (stepId: number) => {
    // Completed steps and steps that need attention are clickable; always navigate in edit mode
    router.push(studySetupStepPath(studyId, stepId, { edit: true, returnTo: "study" }) as Route)
  }

  return (
    <Card title="Setup Progress" collapsible={isComplete} className="mt-4">
      <StepIndicator
        completedSteps={completedStepsList}
        attentionSteps={attentionSteps}
        onClickStep={handleStepClick}
        editable={canEditStudySetup}
        editBlockedTooltip={!canEditStudySetup ? ARCHIVED_STUDY_CANNOT_EDIT_MESSAGE : undefined}
      />
      {!canEditStudySetup && (
        <Alert variant="info" className="mt-4">
          <p>{ARCHIVED_STUDY_CANNOT_EDIT_MESSAGE}</p>
        </Alert>
      )}
      {!isComplete && (
        <Alert variant="warning" className="mt-4">
          {showIssueList ? (
            <>
              <p className="mb-2 font-medium">
                {isLive
                  ? "Your study is open but needs attention. New participants cannot join and downloads are paused until this is fixed."
                  : "Finish these to complete setup."}
              </p>
              <ul className="mb-3 list-disc space-y-1 pl-5 text-sm">
                {issues.map((issue) => (
                  <li key={`${issue.code}-${issue.variableNames.join(",")}`}>
                    {canEditStudySetup ? (
                      <Link
                        className="link link-primary"
                        href={
                          studySetupStepPath(studyId, issue.step, {
                            edit: true,
                            returnTo: "study",
                          }) as Route
                        }
                      >
                        Step {issue.step}
                      </Link>
                    ) : (
                      <span>Step {issue.step}</span>
                    )}
                    : {describeSetupIssue(issue)}
                  </li>
                ))}
              </ul>
              {isLive && feedbackWithheld && (
                <p className="mb-3 text-sm">
                  Participants who already finished see a maintenance message instead of their
                  feedback until the feedback items above are fixed.
                </p>
              )}
            </>
          ) : (
            <p className="mb-2">Complete all steps to open your study for participants.</p>
          )}
          {incompleteStep && (
            <span
              className={!canEditStudySetup ? "tooltip tooltip-top inline-block" : "inline-block"}
              data-tip={!canEditStudySetup ? ARCHIVED_STUDY_CANNOT_EDIT_MESSAGE : undefined}
            >
              <NavigationButton
                className={`btn btn-sm btn-primary ${!canEditStudySetup ? "btn-disabled" : ""}`}
                href={getNextSetupStepUrl(studyId, study) as Route}
                pendingText="Loading"
                disabled={!canEditStudySetup}
              >
                Continue Setup
              </NavigationButton>
            </span>
          )}
        </Alert>
      )}
    </Card>
  )
}
