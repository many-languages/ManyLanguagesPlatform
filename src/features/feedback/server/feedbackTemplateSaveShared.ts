import { Prisma } from "db"
import {
  feedbackTemplateSelect,
  type FeedbackTemplateRscRow,
} from "@/src/features/feedback/feedbackTemplateRscSelect"
import { lockUploadRow, recomputeSetupFlags } from "@/src/features/studies/services"

/**
 * After creating or updating feedback template content: stamp the template with the snapshot it
 * was saved against, recompute the derived setup flags, return the full template row.
 *
 * A template saved while no extraction is approved gets no stamp, so it stays unreviewed.
 */
export async function finalizeFeedbackTemplateAfterContentChange(
  tx: Prisma.TransactionClient,
  studyId: number,
  templateId: number
): Promise<FeedbackTemplateRscRow> {
  const latestUpload = await tx.jatosStudyUpload.findFirst({
    where: { studyId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true },
  })

  if (latestUpload) {
    // Read the approved snapshot under the lock, so the stamp matches what the recompute sees.
    await lockUploadRow(tx, latestUpload.id)
    const { approvedExtractionId } = await tx.jatosStudyUpload.findUniqueOrThrow({
      where: { id: latestUpload.id },
      select: { approvedExtractionId: true },
    })
    await tx.feedbackTemplate.update({
      where: { id: templateId },
      data: { reviewedSnapshotId: approvedExtractionId },
    })
    await recomputeSetupFlags(tx, studyId)
  }

  return tx.feedbackTemplate.findUniqueOrThrow({
    where: { id: templateId },
    select: feedbackTemplateSelect,
  })
}

export type SaveFeedbackTemplateInTransaction = {
  studyId: number
  content: string
  requiredVariableNames?: string[]
}

/**
 * Runs the shared save pipeline inside an existing transaction (caller opens `db.$transaction`).
 */
export async function createFeedbackTemplateInTransaction(
  tx: Prisma.TransactionClient,
  input: SaveFeedbackTemplateInTransaction
): Promise<FeedbackTemplateRscRow> {
  const created = await tx.feedbackTemplate.create({
    data: {
      studyId: input.studyId,
      content: input.content,
      requiredVariableNames: input.requiredVariableNames,
    },
  })

  return finalizeFeedbackTemplateAfterContentChange(tx, input.studyId, created.id)
}

export async function updateFeedbackTemplateInTransaction(
  tx: Prisma.TransactionClient,
  input: { id: number } & SaveFeedbackTemplateInTransaction
): Promise<FeedbackTemplateRscRow> {
  await tx.feedbackTemplate.update({
    where: { id: input.id },
    data: {
      content: input.content,
      requiredVariableNames: input.requiredVariableNames,
    },
  })

  return finalizeFeedbackTemplateAfterContentChange(tx, input.studyId, input.id)
}
