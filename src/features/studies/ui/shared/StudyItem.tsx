import type { StudyWithLatestUpload } from "../../types"
import CollapseCard from "./CollapseCard"
import JoinStudyButton from "../participant/JoinStudyButton"
import { NavigationButton } from "@/src/components/ui/NavigationButton"
import { ArchiveBoxIcon } from "@heroicons/react/24/outline"
import {
  STUDY_NOT_ACCEPTING_PARTICIPANTS_MESSAGE,
  studyAcceptsNewParticipants,
} from "../../domain/participantStudyAccess"
import { isSetupComplete } from "../../domain/setup/setupStatus"

interface StudyItemProps {
  study: Pick<
    StudyWithLatestUpload,
    | "id"
    | "title"
    | "description"
    | "sampleSize"
    | "length"
    | "endDate"
    | "archived"
    | "latestJatosStudyUpload"
  >
  showJoinButton?: boolean
  showOpenButton?: boolean
  /** When false, replaces the join button with a "View Details" navigation link. Defaults to true. */
  isParticipant?: boolean
  /** Server-loaded membership flag for the join button. */
  initialJoined?: boolean
}

export default function StudyItem({
  study,
  showJoinButton,
  showOpenButton = true,
  isParticipant = true,
  initialJoined = false,
}: StudyItemProps) {
  const latestUpload = study.latestJatosStudyUpload
  const joinData =
    latestUpload &&
    latestUpload.jatosStudyId != null &&
    latestUpload.jatosBatchId != null &&
    latestUpload.jatosWorkerType != null
      ? {
          jatosStudyId: latestUpload.jatosStudyId,
          jatosBatchId: latestUpload.jatosBatchId,
          jatosWorkerType: latestUpload.jatosWorkerType,
        }
      : null
  const canJoinStudy = Boolean(showJoinButton) && joinData !== null && isParticipant
  const canViewDetails = Boolean(showJoinButton) && !isParticipant
  // Studies whose setup is incomplete take no new participants; people who already joined keep
  // their "Already Joined" state
  const acceptsNewParticipants = studyAcceptsNewParticipants({
    setupComplete: isSetupComplete(study),
  })

  return (
    <CollapseCard
      title={
        <span className="flex items-center gap-2">
          {study.archived && <ArchiveBoxIcon className="h-5 w-5" />}
          {study.title}
        </span>
      }
      tooltipContent={study.archived ? "Study is archived" : ""}
      className="mb-4"
      actions={
        <>
          {showOpenButton && (
            <NavigationButton
              href={`/studies/${study.id}`}
              pendingText="Opening"
              className="btn-primary"
            >
              Open
            </NavigationButton>
          )}
          {canJoinStudy && (acceptsNewParticipants || initialJoined) && (
            <JoinStudyButton
              studyId={study.id}
              jatosStudyId={joinData!.jatosStudyId}
              jatosBatchId={joinData!.jatosBatchId}
              jatosWorkerType={joinData!.jatosWorkerType}
              initialJoined={initialJoined}
            />
          )}
          {canJoinStudy && !acceptsNewParticipants && !initialJoined && (
            <span
              className="tooltip tooltip-left"
              data-tip={STUDY_NOT_ACCEPTING_PARTICIPANTS_MESSAGE}
            >
              <button className="btn btn-disabled" disabled>
                Not accepting participants
              </button>
            </span>
          )}
          {canViewDetails && (
            <NavigationButton
              href={`/studies/${study.id}`}
              pendingText="Opening"
              className="btn-outline"
            >
              View Details
            </NavigationButton>
          )}
        </>
      }
    >
      <div className="space-y-2">
        {/* Description */}
        {study.description && <p className="text-sm text-base-content/80">{study.description}</p>}

        {/* Participants needed */}
        <p>
          <span className="font-semibold">Participants required:</span> {study.sampleSize}
        </p>

        {/* Study length */}
        <p>
          <span className="font-semibold">Expected length:</span> {study.length}
        </p>

        {/* End date */}
        <p>
          <span className="font-semibold">End date:</span>{" "}
          {new Date(study.endDate).toLocaleDateString()}
        </p>
      </div>
    </CollapseCard>
  )
}
