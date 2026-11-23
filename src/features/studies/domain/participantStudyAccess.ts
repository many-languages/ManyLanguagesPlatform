/**
 * What a participant can do on a study page while the study's setup may be incomplete.
 *
 * Setup is incomplete on a live study when the researcher approves a new extraction (for example
 * after a larger pilot) and still owes a codebook or feedback update. Until that is fixed the study
 * takes no new participants and nobody can start a run, but participants who already finished keep
 * their completion status and feedback. Whether the feedback itself is safe to show is decided by
 * the feedback loader, not here.
 */

/** Shown to people who try to join while the study takes no new participants. */
export const STUDY_NOT_ACCEPTING_PARTICIPANTS_MESSAGE =
  "This study is not accepting new participants right now."

/** Whether the participant gets the study page, or only the "not accepting participants" notice. */
export function participantMayViewStudyPage(input: {
  setupComplete: boolean
  completed: boolean
}): boolean {
  return input.setupComplete || input.completed
}

/** Whether the participant can start a run: only while setup is complete, open and active. */
export function participantMayRunStudy(input: {
  setupComplete: boolean
  active: boolean
  status: string
}): boolean {
  return input.setupComplete && input.active && input.status === "OPEN"
}

/** Whether people who have not joined can join. Already-joined participants are never affected. */
export function studyAcceptsNewParticipants(input: { setupComplete: boolean }): boolean {
  return input.setupComplete
}
