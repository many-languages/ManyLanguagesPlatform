"use client"

import { useMemo, useState } from "react"
import { useSession } from "@blitzjs/auth"

import { Alert } from "@/src/components/ui/Alert"
import Step3Instructions from "./Step3Instructions"
import Step3Actions from "./Step3Actions"
import StepNavigation from "../StepNavigation"
import { usePilotStatusCheck } from "./usePilotStatusCheck"

import type { StudyWithRelations } from "../../../../types"

interface Step3ContentProps {
  study: StudyWithRelations
  initialRunUrl: string | null
}

export default function Step3Content({ study, initialRunUrl }: Step3ContentProps) {
  const { userId } = useSession()
  const latestUpload = study.latestJatosStudyUpload
  const jatosStudyUploadId = latestUpload?.id ?? null
  const jatosStudyId = latestUpload?.jatosStudyId ?? null
  const jatosBatchId = latestUpload?.jatosBatchId ?? null
  const step3Completed = latestUpload?.step3Completed ?? false

  const researcher = useMemo(
    () => study.researchers?.find((r) => r.userId === userId) ?? null,
    [study.researchers, userId]
  )
  const researcherId = researcher?.id ?? null

  const [jatosRunUrl, setJatosRunUrl] = useState<string | null>(initialRunUrl)

  const { pilotCompleted, checkPilotStatus } = usePilotStatusCheck({
    studyId: study.id,
    jatosStudyUUID: study.jatosStudyUUID,
    jatosStudyUploadId,
    jatosRunUrl,
    step3Completed,
  })

  if (!researcherId) {
    return <p className="text-error">You are not assigned as a researcher to this study.</p>
  }

  return (
    <>
      <Alert variant="info" title="Pilot every path through your study" className="mb-6">
        <p>
          Variables are only discovered from your pilot runs. If your study branches, for example by
          condition, by a participant&apos;s answer, by screening or by randomization, run the pilot
          once for each branch. A variable that no pilot run produced will not appear in the
          codebook, cannot be used in your feedback and is left out of the cleaned results download,
          even if participants provide it later.
        </p>
      </Alert>

      <Step3Instructions
        pilotCompleted={pilotCompleted}
        jatosRunUrl={jatosRunUrl}
        hasJatosSetup={!!(jatosStudyId && jatosBatchId)}
      />

      <Step3Actions
        studyId={study.id}
        pilotCompleted={pilotCompleted}
        jatosRunUrl={jatosRunUrl}
        researcherId={researcherId!}
        jatosStudyUploadId={jatosStudyUploadId}
        jatosStudyId={jatosStudyId}
        jatosBatchId={jatosBatchId}
        jatosStudyUUID={study.jatosStudyUUID}
        onPilotLinkGenerated={(runUrl) => {
          setJatosRunUrl(runUrl)
        }}
        onCheckStatus={() => checkPilotStatus(true)}
      />

      <StepNavigation
        studyId={study.id}
        prev="step2"
        next="step4"
        disableNext={!jatosRunUrl || !pilotCompleted}
        nextTooltip={
          !jatosRunUrl
            ? "Please generate a test link first"
            : !pilotCompleted
            ? "Please complete the pilot study and verify completion before proceeding"
            : undefined
        }
      />
    </>
  )
}
