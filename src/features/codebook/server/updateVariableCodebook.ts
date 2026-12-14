import db from "db"
import {
  isStudySetupComplete,
  lockUploadRow,
  notifySetupNeedsAttention,
  recomputeSetupFlags,
  withStudyWriteAccess,
} from "@/src/features/studies/services"
import type { SetupIssue } from "@/src/features/studies/domain/setup/setupIssues"
import { assertMutuallyExclusiveGroupKeys } from "../domain/codebookGroups"

export type UpdateVariableCodebookInput = {
  studyId: number
  variables: Array<{
    variableKey: string
    variableName: string
    dslKey: string
    description: string | null
    personalData: boolean
  }>
  groups: Array<{
    groupKey: string
    description: string | null
  }>
}

export type UpdateVariableCodebookResult = {
  success: true
  /** The saved codebook now flags a variable the feedback template uses as personal data. */
  feedbackPersonalDataConflict: boolean
  /** What still keeps setup from being complete after this save. */
  issues: SetupIssue[]
}

export async function updateVariableCodebookRsc(
  input: UpdateVariableCodebookInput
): Promise<UpdateVariableCodebookResult> {
  return withStudyWriteAccess(input.studyId, async (_sId, _uId) => {
    const study = await db.study.findUnique({
      where: { id: input.studyId },
      select: {
        jatosStudyUploads: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { id: true, approvedExtractionId: true },
        },
      },
    })

    const latestUpload = study?.jatosStudyUploads[0] ?? null
    const approvedExtractionId = latestUpload?.approvedExtractionId
    if (!latestUpload || !approvedExtractionId) {
      throw new Error("No approved extraction found for this study.")
    }

    const extractionVariables = await db.studyVariable.findMany({
      where: {
        extractionSnapshotId: approvedExtractionId,
      },
      select: { variableKey: true },
    })

    const extractionVariableKeys = new Set(extractionVariables.map((v) => v.variableKey))
    const inputVariableKeys = new Set(input.variables.map((v) => v.variableKey))

    const allKeysValid = input.variables.every((v) => extractionVariableKeys.has(v.variableKey))
    if (!allKeysValid) {
      throw new Error("One or more variables do not belong to this study.")
    }

    const codebook =
      (await db.codebook.findUnique({
        where: { studyId: input.studyId },
        select: { id: true },
      })) ??
      (await db.codebook.create({
        data: { studyId: input.studyId },
        select: { id: true },
      }))

    const inputGroupKeys = new Set(input.groups.map((g) => g.groupKey))
    assertMutuallyExclusiveGroupKeys(input.groups.map((g) => g.groupKey))

    const wasComplete = await isStudySetupComplete(input.studyId)

    const evaluation = await db.$transaction(async (tx) => {
      // The payload was checked against the snapshot approved when this request started. If a
      // re-approval landed since, stamping the new snapshot would claim a review that never happened.
      await lockUploadRow(tx, latestUpload.id)
      const current = await tx.jatosStudyUpload.findUniqueOrThrow({
        where: { id: latestUpload.id },
        select: { approvedExtractionId: true },
      })
      if (current.approvedExtractionId !== approvedExtractionId) {
        throw new Error(
          "The extracted variables changed while you were editing. Reload the page and review the codebook again."
        )
      }

      await tx.codebookEntry.deleteMany({
        where: {
          codebookId: codebook.id,
          variableKey: { notIn: Array.from(inputVariableKeys) },
        },
      })

      await tx.codebookGroup.deleteMany({
        where: {
          codebookId: codebook.id,
          groupKey: { notIn: Array.from(inputGroupKeys) },
        },
      })

      await Promise.all([
        ...input.variables.map((v) =>
          tx.codebookEntry.upsert({
            where: {
              codebookId_variableKey: {
                codebookId: codebook.id,
                variableKey: v.variableKey,
              },
            },
            update: {
              variableName: v.variableName,
              dslKey: v.dslKey,
              description: v.description,
              personalData: v.personalData,
            },
            create: {
              codebookId: codebook.id,
              variableKey: v.variableKey,
              variableName: v.variableName,
              dslKey: v.dslKey,
              description: v.description,
              personalData: v.personalData,
            },
          })
        ),
        ...input.groups.map((g) =>
          tx.codebookGroup.upsert({
            where: {
              codebookId_groupKey: {
                codebookId: codebook.id,
                groupKey: g.groupKey,
              },
            },
            update: {
              description: g.description,
            },
            create: {
              codebookId: codebook.id,
              groupKey: g.groupKey,
              description: g.description,
            },
          })
        ),
      ])

      // Saving is the researcher's review of exactly this snapshot's variables.
      await tx.codebook.update({
        where: { id: codebook.id },
        data: { reviewedSnapshotId: approvedExtractionId },
      })

      // Step 5 follows from what was just saved, and so can step 6: a variable newly flagged as
      // personal data or left without a description changes what feedback may use.
      const result = await recomputeSetupFlags(tx, input.studyId)
      if (!result) throw new Error("No JATOS upload found for this study")
      return result
    })

    await notifySetupNeedsAttention(input.studyId, { wasComplete })

    return {
      success: true as const,
      feedbackPersonalDataConflict: evaluation.issues.some(
        (issue) => issue.code === "feedback.personal_data"
      ),
      issues: evaluation.issues,
    }
  })
}
