"use client"

import { usePathname } from "next/navigation"
import clsx from "clsx"

interface StepIndicatorProps {
  completedSteps: number[]
  /** Steps that are not complete but can be opened because they need the researcher's attention. */
  attentionSteps?: number[]
  onClickStep?: (stepId: number) => void
  editable?: boolean
  /** When `editable` is false but steps are completed, explain why edit navigation is blocked (e.g. archived). */
  editBlockedTooltip?: string
}

const steps = [
  { id: 1, name: "General info", path: "step1" },
  { id: 2, name: "JATOS setup", path: "step2" },
  { id: 3, name: "Test run", path: "step3" },
  { id: 4, name: "Debug", path: "step4" },
  { id: 5, name: "Codebook", path: "step5" },
  { id: 6, name: "Feedback", path: "step6" },
]

export default function StepIndicator({
  completedSteps,
  attentionSteps = [],
  onClickStep,
  editable = false,
  editBlockedTooltip,
}: StepIndicatorProps) {
  const pathname = usePathname()

  // Only detect current step if we're actually on a setup page
  const isOnSetupPage = pathname.includes("/setup/")
  const step = isOnSetupPage ? steps.find((s) => pathname.endsWith(s.path)) : null
  const currentStep = step ? step.id : null // null means no current step (e.g., on study page)

  return (
    <ul className="steps w-full">
      {steps.map((s) => {
        const isCompleted = completedSteps.includes(s.id)
        const isCurrent = currentStep !== null && currentStep === s.id
        const isUpToCurrent = currentStep !== null && s.id <= currentStep // Steps up to and including current (only on setup pages)
        const needsAttention = !isCompleted && attentionSteps.includes(s.id)
        // Completed steps can be edited, and so can steps that need attention
        const isClickable = editable && onClickStep && (isCompleted || needsAttention)

        return (
          <li
            key={s.id}
            className={clsx(
              "step",
              (isCompleted || isUpToCurrent) && "step-primary", // Color completed steps OR steps up to current (for edge coloring)
              isCurrent && "step-secondary", // Highlight current step (overrides primary on node but edges remain colored)
              needsAttention && "step-warning",
              isClickable &&
                "cursor-pointer hover:[&::after]:ring-3 hover:[&::after]:ring-secondary dark:hover:[&::after]:ring-secondary",
              editable && !isCompleted && !needsAttention && "opacity-50 cursor-not-allowed"
            )}
            onClick={isClickable ? () => onClickStep(s.id) : undefined}
            title={
              needsAttention && editable
                ? "Needs your attention"
                : editable && !isCompleted
                ? "Complete this step first"
                : isCompleted && editable
                ? "Click to edit"
                : !editable && isCompleted && editBlockedTooltip
                ? editBlockedTooltip
                : undefined
            }
          >
            {s.name}
            {isCompleted && editable && (
              <span className="text-xs text-base-content/70">(editable)</span>
            )}
          </li>
        )
      })}
    </ul>
  )
}
