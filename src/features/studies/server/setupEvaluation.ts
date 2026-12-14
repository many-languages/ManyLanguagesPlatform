import db, { Prisma } from "db"
import { parseRequiredVariableNamesFromDb } from "@/src/features/feedback/domain/parseRequiredVariableNamesFromDb"
import {
  evaluateSetup,
  type SetupEvaluation,
  type SetupEvaluationInput,
} from "../domain/setup/evaluateSetup"
import { diffVariables, sameVariableSet } from "../domain/setup/variableSets"

type DbClient = Prisma.TransactionClient | typeof db

export type StudySetupEvaluation = SetupEvaluation & {
  /** Latest upload the evaluation is about; null while the study has no upload. */
  uploadId: number | null
  /** The snapshot approved for that upload; null until step 4 is approved. */
  approvedSnapshotId: number | null
}

async function findLatestUpload(client: DbClient, studyId: number) {
  return client.jatosStudyUpload.findFirst({
    where: { studyId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, approvedExtractionId: true },
  })
}

/** Everything `evaluateSetup` needs for one study, read with the given client. */
async function loadSetupEvaluationInput(
  client: DbClient,
  studyId: number,
  approvedSnapshotId: number | null
): Promise<SetupEvaluationInput> {
  const [variables, codebook, template] = await Promise.all([
    approvedSnapshotId === null
      ? Promise.resolve([])
      : client.studyVariable.findMany({
          where: { extractionSnapshotId: approvedSnapshotId },
          select: { variableKey: true, dslKey: true },
        }),
    client.codebook.findUnique({
      where: { studyId },
      select: {
        reviewedSnapshotId: true,
        entries: { select: { variableKey: true, description: true, personalData: true } },
        groups: { select: { groupKey: true, description: true } },
      },
    }),
    client.feedbackTemplate.findUnique({
      where: { studyId },
      select: { reviewedSnapshotId: true, content: true, requiredVariableNames: true },
    }),
  ])

  return {
    approvedSnapshotId,
    variables,
    codebook,
    template: template && {
      reviewedSnapshotId: template.reviewedSnapshotId,
      content: template.content,
      requiredVariableNames: parseRequiredVariableNamesFromDb(template.requiredVariableNames),
    },
  }
}

/** Reads the stored artifacts and reports every issue keeping the study's setup incomplete. */
export async function evaluateStudySetup(
  studyId: number,
  client: DbClient = db
): Promise<StudySetupEvaluation> {
  const upload = await findLatestUpload(client, studyId)
  const input = await loadSetupEvaluationInput(
    client,
    studyId,
    upload?.approvedExtractionId ?? null
  )
  return {
    ...evaluateSetup(input),
    uploadId: upload?.id ?? null,
    approvedSnapshotId: upload?.approvedExtractionId ?? null,
  }
}

/** Holds the upload row until the transaction ends, so setup changes to it run one at a time. */
export async function lockUploadRow(tx: Prisma.TransactionClient, uploadId: number) {
  await tx.$queryRaw`SELECT "id" FROM "JatosStudyUpload" WHERE "id" = ${uploadId} FOR UPDATE`
}

/**
 * The only writer of `step5Completed` and `step6Completed`. Call it inside the transaction of
 * every change that can affect them: a codebook save, a template save and an extraction approval.
 *
 * The latest upload row is locked first, so two researchers saving at the same time are evaluated
 * one after the other, each against the other's committed result. Without the lock both could read
 * the old state and the last writer would leave a stale flag behind.
 */
export async function recomputeSetupFlags(
  tx: Prisma.TransactionClient,
  studyId: number
): Promise<StudySetupEvaluation | null> {
  const latest = await findLatestUpload(tx, studyId)
  if (!latest) return null

  await lockUploadRow(tx, latest.id)

  // Read again under the lock: the approved snapshot may have changed while we waited for it.
  const evaluation = await evaluateStudySetup(studyId, tx)
  if (evaluation.uploadId === null) return null

  await tx.jatosStudyUpload.update({
    where: { id: evaluation.uploadId },
    data: {
      step5Completed: evaluation.step5Completed,
      step6Completed: evaluation.step6Completed,
    },
  })
  return evaluation
}

/**
 * Called when a new snapshot is approved on an upload that already had one.
 *
 * If the researcher already reviewed the codebook and template against the previous snapshot and
 * the new one offers exactly the same variables (more pilot runs, same paths), nothing new needs
 * reviewing, so the review stamps move to the new snapshot. Otherwise they stay behind and the
 * artifacts count as not reviewed until the researcher saves them again.
 */
export async function carryReviewStampsForward(
  tx: Prisma.TransactionClient,
  input: { studyId: number; previousSnapshotId: number | null; nextSnapshotId: number }
): Promise<boolean> {
  const { studyId, previousSnapshotId, nextSnapshotId } = input
  if (previousSnapshotId === null || previousSnapshotId === nextSnapshotId) return false

  const [previous, next] = await Promise.all([
    tx.studyVariable.findMany({
      where: { extractionSnapshotId: previousSnapshotId },
      select: { variableKey: true, type: true },
    }),
    tx.studyVariable.findMany({
      where: { extractionSnapshotId: nextSnapshotId },
      select: { variableKey: true, type: true },
    }),
  ])
  if (!sameVariableSet(previous, next)) return false

  await Promise.all([
    tx.codebook.updateMany({
      where: { studyId, reviewedSnapshotId: previousSnapshotId },
      data: { reviewedSnapshotId: nextSnapshotId },
    }),
    tx.feedbackTemplate.updateMany({
      where: { studyId, reviewedSnapshotId: previousSnapshotId },
      data: { reviewedSnapshotId: nextSnapshotId },
    }),
  ])
  return true
}

/**
 * Which variables came or went between the snapshot an artifact was last reviewed against and the
 * snapshot that is approved now, so the researcher can see what to look at again. Null when the
 * artifact was never reviewed or is already reviewed against the approved snapshot.
 */
export async function loadVariableChangesSinceReview(
  reviewedSnapshotId: number | null,
  approvedSnapshotId: number | null,
  client: DbClient = db
): Promise<{ added: string[]; removed: string[] } | null> {
  if (reviewedSnapshotId === null || approvedSnapshotId === null) return null
  if (reviewedSnapshotId === approvedSnapshotId) return null

  const [reviewed, approved] = await Promise.all([
    client.studyVariable.findMany({
      where: { extractionSnapshotId: reviewedSnapshotId },
      select: { variableKey: true, dslKey: true },
    }),
    client.studyVariable.findMany({
      where: { extractionSnapshotId: approvedSnapshotId },
      select: { variableKey: true, dslKey: true },
    }),
  ])
  return diffVariables(reviewed, approved)
}
