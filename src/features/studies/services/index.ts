/**
 * Stable cross-feature server surface for other features' server code.
 * Keep this narrower than the full feature barrel.
 */
export { withStudyAccess, withStudyWriteAccess, verifyResearcherStudyAccess } from "./access"
export { getAllPilotResultsRsc } from "./pilotResults"
export type { PilotResultsContext } from "./pilotResults"
export { getSetupCompletionRsc, isSetupCompleteFromFlags } from "./setup"
export type { SetupStepFlags } from "./setup"
export {
  carryReviewStampsForward,
  evaluateStudySetup,
  loadVariableChangesSinceReview,
  lockUploadRow,
  recomputeSetupFlags,
} from "../server/setupEvaluation"
export type { StudySetupEvaluation } from "../server/setupEvaluation"
export { notifySetupNeedsAttention } from "../server/notifySetupNeedsAttention"
export { isStudySetupComplete } from "../server/studySetupStatus"
