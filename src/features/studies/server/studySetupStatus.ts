import db from "db"
import { isSetupCompleteFromFlags } from "../domain/setup/setupStatus"

/**
 * Whether every setup step of the study's latest upload is complete. Reads the stored flags, which
 * `recomputeSetupFlags` keeps in step with the codebook, the feedback template and the snapshot.
 * Does not check who is asking; callers verify access first.
 */
export async function isStudySetupComplete(studyId: number): Promise<boolean> {
  const upload = await db.jatosStudyUpload.findFirst({
    where: { studyId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      step1Completed: true,
      step2Completed: true,
      step3Completed: true,
      step4Completed: true,
      step5Completed: true,
      step6Completed: true,
    },
  })
  return upload !== null && isSetupCompleteFromFlags(upload)
}
