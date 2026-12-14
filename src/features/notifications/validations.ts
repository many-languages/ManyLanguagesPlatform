import { z } from "zod"

export const RouteDataSchema = z.object({
  path: z.string().min(1),
  params: z.record(z.union([z.string(), z.number(), z.boolean()])).optional(),
})

export const dataCollectionStartedSchema = z.object({
  studyTitle: z.string(),
  endDate: z.string().optional(),
})

export const studySetupCompletedSchema = z.object({
  studyTitle: z.string(),
  setupCompletedAt: z.string().optional(),
  nextStep: z.string().optional(),
})

export const studySetupNeedsAttentionSchema = z.object({
  studyTitle: z.string(),
  /** What is left to fix, one short sentence each. */
  reasons: z.array(z.object({ text: z.string() })).min(1),
  /** True when finished participants currently see a maintenance message instead of feedback. */
  feedbackWithheld: z.boolean().optional(),
})

export const dataCollectionStatusChangedSchema = z.object({
  studyTitle: z.string(),
  status: z.enum(["enabled", "disabled"]),
  changedAt: z.string().optional(),
})

export const adminStudyApprovedSchema = z.object({
  studyTitle: z.string(),
  reviewedAt: z.string().optional(),
})

export const adminStudyRejectedSchema = z.object({
  studyTitle: z.string(),
  reviewedAt: z.string().optional(),
})

export const newStudyPendingAdminReviewSchema = z.object({
  studyTitle: z.string(),
  submittedAt: z.string().optional(),
})

export const templateSchemaMap: Record<string, z.ZodSchema<any>> = {
  dataCollectionStarted: dataCollectionStartedSchema,
  studySetupCompleted: studySetupCompletedSchema,
  studySetupNeedsAttention: studySetupNeedsAttentionSchema,
  dataCollectionStatusChanged: dataCollectionStatusChangedSchema,
  adminStudyApproved: adminStudyApprovedSchema,
  adminStudyRejected: adminStudyRejectedSchema,
  newStudyPendingAdminReview: newStudyPendingAdminReviewSchema,
}

export const getTemplateSchema = (templateId: string) => {
  const schema = templateSchemaMap[templateId]
  if (!schema) {
    throw new Error(`No schema found for notification template: ${templateId}`)
  }
  return schema
}

export const validateTemplateData = <T>(
  templateId: string,
  data: unknown
): { success: true; data: T } | { success: false; errors: string } => {
  const schema = getTemplateSchema(templateId)
  const result = schema.safeParse(data)
  if (!result.success) {
    const errors = result.error.errors.map((error) => error.message).join(", ")
    return { success: false, errors }
  }
  return { success: true, data: result.data as T }
}

/** Bulk notification actions (mark read/unread, delete). */
export const NotificationIdsInput = z.array(z.number().int().positive()).max(100)

export const ToggleNotificationPinnedSchema = z.object({
  notificationId: z.number().int().positive(),
  pinned: z.boolean(),
})

export type ToggleNotificationPinnedInput = z.infer<typeof ToggleNotificationPinnedSchema>
