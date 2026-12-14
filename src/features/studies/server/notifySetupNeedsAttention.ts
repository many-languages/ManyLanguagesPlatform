import db from "db"
import { sendNotification } from "@/src/features/notifications/index.server"
import { describeSetupIssue } from "../domain/setup/setupIssueMessages"
import { feedbackWithholdingIssues } from "../domain/setup/setupIssues"
import { evaluateStudySetup } from "./setupEvaluation"
import { isStudySetupComplete } from "./studySetupStatus"

/**
 * Tells a study's researchers that setup stopped being complete while the study is open for
 * participants, which is when new participants stop being admitted and downloads pause.
 *
 * Call it after the change has been committed, with whether setup was complete just before the
 * change. It only speaks up on that one transition: a study that was not live, was not complete
 * before, or is still complete sends nothing. It never throws, because failing to notify must not
 * undo or fail the save that caused it.
 */
export async function notifySetupNeedsAttention(
  studyId: number,
  before: { wasComplete: boolean }
): Promise<void> {
  try {
    if (!before.wasComplete) return

    const study = await db.study.findUnique({
      where: { id: studyId },
      select: {
        title: true,
        status: true,
        archived: true,
        researchers: { select: { userId: true } },
      },
    })
    if (!study || study.archived || study.status !== "OPEN") return
    if (await isStudySetupComplete(studyId)) return

    const { issues } = await evaluateStudySetup(studyId)
    if (issues.length === 0 || study.researchers.length === 0) return

    await sendNotification({
      templateId: "studySetupNeedsAttention",
      recipients: study.researchers.map((researcher) => researcher.userId),
      data: {
        studyTitle: study.title,
        reasons: issues.map((issue) => ({
          text: `Step ${issue.step}: ${describeSetupIssue(issue)}`,
        })),
        feedbackWithheld: feedbackWithholdingIssues(issues).length > 0,
      },
      routeData: { path: "/studies/[studyId]", params: { studyId } },
      studyId,
    })
  } catch (error) {
    console.error("Failed to notify researchers that setup needs attention:", error)
  }
}
