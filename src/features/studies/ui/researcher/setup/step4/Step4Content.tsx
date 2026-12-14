"use client"

import { useMemo, useState } from "react"
import { useRouter } from "next/navigation"
import type { Route } from "next"
import { useMutation } from "@blitzjs/rpc"
import { toast } from "react-hot-toast"

import approveExtraction from "@/src/features/studies/mutations/approveExtraction"
import StepNavigation from "../StepNavigation"
import type { ValidationData } from "@/src/features/studies/server/getValidationData"
import { AsyncButton } from "@/src/components/ui/AsyncButton"
import { studySetupStepPath } from "../../../../domain/setup/setupRoutes"
import Step4Instructions from "./Step4Instructions"
import ReapproveExtractionModal from "./ReapproveExtractionModal"
import { useExtractionBundle } from "./useExtractionBundle"
import { describeExtractionDrift } from "../../../../domain/setup/extractionDrift"
import { Alert } from "@/src/components/ui/Alert"

import type { StudyWithRelations } from "../../../../types"

// Dashboard Components
import SummaryDashboard from "./dashboard/SummaryDashboard"
import AggregatedVariableTable from "./dashboard/AggregatedVariableTable"
import CrossRunDiagnosticsList from "./dashboard/CrossRunDiagnosticsList"
import ExtractionDiagnosticsList from "./dashboard/ExtractionDiagnosticsList"
import RunInspector from "./dashboard/RunInspector"

interface Step4ContentProps {
  validationData: ValidationData
  study: StudyWithRelations
}

const MAX_DIAGNOSTICS_SUMMARY = 99

export default function Step4Content({ validationData, study }: Step4ContentProps) {
  const router = useRouter()
  const studyId = study.id
  const [approveExtractionMutation] = useMutation(approveExtraction)
  const latestUpload = study.latestJatosStudyUpload
  const step4Completed = latestUpload?.step4Completed ?? false

  const hasPilotResults = validationData.pilotResults.length > 0
  const [activeTab, setActiveTab] = useState<
    "overview" | "variables" | "diagnostics" | "inspector"
  >("overview")

  const { activeBundle, hasExtractedVariables, dashboardStats, handleRunExtraction } =
    useExtractionBundle({ studyId, validationData })

  // The Diagnostics tab lists both extraction issues and cross-run issues, so the badge counts both
  const diagnosticsErrorCount =
    (dashboardStats?.variableErrorCount ?? 0) + (dashboardStats?.structuralErrorCount ?? 0)
  const diagnosticsWarningCount =
    (dashboardStats?.variableWarningCount ?? 0) + (dashboardStats?.structuralWarningCount ?? 0)

  // Pilot runs added since the approval are only used once the extraction is approved again.
  const drift = useMemo(
    () =>
      describeExtractionDrift({
        approvedRunIds: validationData.approvedExtraction?.pilotRunIds ?? null,
        approvedVariables: validationData.approvedExtraction?.variables ?? [],
        currentRunIds: validationData.pilotResults.map((run) => run.id),
        currentVariables: activeBundle?.variables ?? null,
      }),
    [validationData.approvedExtraction, validationData.pilotResults, activeBundle]
  )
  const needsReapproval = step4Completed && drift.pilotRunsChanged
  const isLive = study.status === "OPEN"
  const [confirmOpen, setConfirmOpen] = useState(false)

  const approveAndContinue = async () => {
    try {
      await approveExtractionMutation({ studyId: study.id })
      setConfirmOpen(false)
      router.refresh()
      router.push(studySetupStepPath(studyId, 5) as Route)
    } catch {
      toast.error("Failed to save step 4 completion. Please try again.")
    }
  }

  const handleComplete = async () => {
    if (step4Completed && !needsReapproval) {
      router.push(studySetupStepPath(studyId, 5) as Route)
      return
    }
    // Without an extraction of the current runs nobody can say what approving would change, so
    // run it first and let the researcher see the result.
    if (needsReapproval && !drift.variablesKnown) {
      await handleRunExtraction()
      return
    }
    // Approving again changes what has to be reviewed only when the variables themselves change.
    if (needsReapproval && drift.variablesChanged) {
      setConfirmOpen(true)
      return
    }
    await approveAndContinue()
  }

  if (!hasPilotResults) {
    return (
      <div className="space-y-4">
        <div className="alert alert-warning">
          <span>
            No pilot results found for this study version. Please collect pilot responses first.
          </span>
        </div>
        <div className="flex justify-end">
          <AsyncButton
            onClick={() => router.push(studySetupStepPath(studyId, 3) as Route)}
            className="btn btn-primary"
          >
            Go to Step 3
          </AsyncButton>
        </div>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {needsReapproval && (
        <Alert variant="warning">
          <div className="space-y-2">
            <p>
              You have pilot runs that are not part of the approved variables yet.{" "}
              {!drift.variablesKnown
                ? "Run the extraction to see whether they add new variables."
                : drift.variablesChanged
                ? "Approving them changes the variable list, so the codebook and the feedback template need a new review."
                : "They add no new variables, so approving them changes nothing to review."}
            </p>
            {drift.added.length > 0 && (
              <div>
                <div className="font-semibold">New variables</div>
                <div className="text-sm break-words">{drift.added.join(", ")}</div>
              </div>
            )}
            {drift.removed.length > 0 && (
              <div>
                <div className="font-semibold">Variables no longer extracted</div>
                <div className="text-sm break-words">{drift.removed.join(", ")}</div>
              </div>
            )}
          </div>
        </Alert>
      )}

      {!activeBundle && (
        <div className="p-12 text-center bg-base-100 rounded-lg border border-dashed border-base-300">
          <h3 className="text-lg font-semibold mb-2">No Extraction Data</h3>
          <p className="mb-4 text-base-content/60">Run the extraction to analyze pilot results.</p>
          <AsyncButton
            onClick={handleRunExtraction}
            loadingText="Running"
            className="btn btn-primary"
          >
            Run Extraction Now
          </AsyncButton>
        </div>
      )}

      {activeBundle && dashboardStats && (
        <>
          <div className="tabs tabs-boxed bg-base-100 p-1 mb-4 shadow-sm" role="tablist">
            <button
              role="tab"
              className={`tab transition-all duration-200 ${
                activeTab === "overview"
                  ? "tab-active font-bold text-primary shadow-sm"
                  : "hover:text-primary"
              }`}
              onClick={() => setActiveTab("overview")}
            >
              Overview
            </button>
            <button
              role="tab"
              className={`tab transition-all duration-200 ${
                activeTab === "variables"
                  ? "tab-active font-bold text-primary shadow-sm"
                  : "hover:text-primary"
              }`}
              onClick={() => setActiveTab("variables")}
            >
              Variables
              <span
                className={`ml-2 badge badge-sm transition-colors ${
                  activeTab === "variables" ? "badge-primary" : "badge-ghost"
                }`}
              >
                {dashboardStats.variableCount}
              </span>
            </button>
            <button
              role="tab"
              className={`tab transition-all duration-200 ${
                activeTab === "diagnostics"
                  ? "tab-active font-bold text-primary shadow-sm"
                  : "hover:text-primary"
              }`}
              onClick={() => setActiveTab("diagnostics")}
            >
              Diagnostics
              {diagnosticsErrorCount > 0 ? (
                <span
                  className={`ml-2 badge badge-sm ${
                    activeTab === "diagnostics" ? "badge-primary" : "badge-error"
                  }`}
                >
                  {diagnosticsErrorCount}
                </span>
              ) : (
                diagnosticsWarningCount > 0 && (
                  <span
                    className={`ml-2 badge badge-sm ${
                      activeTab === "diagnostics" ? "badge-primary" : "badge-warning"
                    }`}
                  >
                    {diagnosticsWarningCount}
                  </span>
                )
              )}
            </button>
            <button
              role="tab"
              className={`tab transition-all duration-200 ${
                activeTab === "inspector"
                  ? "tab-active font-bold text-primary shadow-sm"
                  : "hover:text-primary"
              }`}
              onClick={() => setActiveTab("inspector")}
            >
              Run Inspector
            </button>
          </div>

          <div className="min-h-[400px]">
            {activeTab === "overview" && (
              <SummaryDashboard stats={dashboardStats} onNavigate={(tab) => setActiveTab(tab)} />
            )}
            {activeTab === "variables" &&
              (hasExtractedVariables ? (
                <AggregatedVariableTable
                  variables={activeBundle.variables}
                  totalRuns={validationData.pilotResults.length}
                />
              ) : (
                <div className="alert alert-warning">
                  <span>
                    No variables were extracted from the pilot runs.
                    {diagnosticsErrorCount + diagnosticsWarningCount > 0
                      ? " The Diagnostics tab lists what was found in the pilot data."
                      : ""}
                  </span>
                </div>
              ))}
            {activeTab === "diagnostics" && (
              <div className="bg-base-100 p-6 rounded-lg shadow space-y-10">
                <section>
                  <h2 className="text-xl font-bold mb-6">Extraction Diagnostics</h2>
                  <ExtractionDiagnosticsList
                    diagnostics={{
                      run: activeBundle.diagnostics.run ?? [],
                      component: new Map(activeBundle.diagnostics.component ?? []),
                      variable: new Map(activeBundle.diagnostics.variable ?? []),
                    }}
                  />
                </section>
                <section>
                  <h2 className="text-xl font-bold mb-6">Cross-Run Diagnostics</h2>
                  <CrossRunDiagnosticsList
                    diagnostics={
                      activeBundle.diagnostics.crossRun
                        ? {
                            run: activeBundle.diagnostics.crossRun.run,
                            component: new Map(activeBundle.diagnostics.crossRun.component),
                            variable: new Map(activeBundle.diagnostics.crossRun.variable),
                          }
                        : undefined
                    }
                  />
                </section>
              </div>
            )}
            {activeTab === "inspector" && (
              <RunInspector
                runs={validationData.pilotResults}
                pilotLinkLabels={validationData.pilotLinkLabels}
                activeBundle={activeBundle}
              />
            )}
          </div>
        </>
      )}

      <StepNavigation
        studyId={studyId}
        prev="step3"
        next="step5"
        disableNext={!hasPilotResults || !activeBundle || !hasExtractedVariables}
        onNext={handleComplete}
        nextLabel={
          needsReapproval
            ? "Approve Updated Extraction"
            : step4Completed
            ? "Next"
            : "Approve Extraction"
        }
        nextTooltip={
          !hasPilotResults
            ? "No pilot results found. Please collect pilot responses first."
            : !activeBundle
            ? "Run extraction first."
            : !hasExtractedVariables
            ? "No variables were extracted. Review diagnostics or pilot data and run extraction again."
            : undefined
        }
      />

      <ReapproveExtractionModal
        open={confirmOpen}
        added={drift.added}
        removed={drift.removed}
        isLive={isLive}
        onConfirm={approveAndContinue}
        onCancel={() => setConfirmOpen(false)}
      />
    </div>
  )
}
