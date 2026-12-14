import db, { type Study, type User } from "db"

/** Row builders shared by the DB tests of the setup evaluation. */

export const unique = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`

export type FixtureVariable = {
  variableKey: string
  dslKey: string
  variableName?: string
  type?: string
}

export const SCORE: FixtureVariable = { variableKey: "$.score", dslKey: "score" }
export const RT: FixtureVariable = { variableKey: "$.task.rt", dslKey: "task.rt" }
export const EMAIL: FixtureVariable = { variableKey: "$.email", dslKey: "email" }

export async function createResearcherWithStudy(prefix: string): Promise<{
  researcher: User
  study: Study
  uploadId: number
}> {
  const researcher = await db.user.create({
    data: { email: `${prefix}-${unique()}@example.com`, roles: ["RESEARCHER"] },
  })
  const study = await db.study.create({
    data: {
      title: `${prefix} study`,
      description: "setup evaluation test study",
      startDate: new Date("2026-01-01T00:00:00.000Z"),
      endDate: new Date("2026-12-31T00:00:00.000Z"),
      sampleSize: 10,
      payment: "none",
      length: "10 minutes",
      status: "OPEN",
      adminApproved: true,
      jatosStudyUUID: `${prefix}-${unique()}`,
      researchers: { create: { userId: researcher.id, role: "PI" } },
    },
  })
  const upload = await createUpload(study.id)
  return { researcher, study, uploadId: upload.id }
}

let versionCounter = 0

/** A new upload row, the way an import creates it: the newest one is the study's latest. */
export async function createUpload(studyId: number, overrides: { buildHash?: string } = {}) {
  const latest = await db.jatosStudyUpload.findFirst({
    where: { studyId },
    orderBy: { versionNumber: "desc" },
    select: { versionNumber: true },
  })
  versionCounter += 1
  return db.jatosStudyUpload.create({
    data: {
      studyId,
      versionNumber: (latest?.versionNumber ?? 0) + 1,
      jatosStudyId: 300000 + versionCounter + Math.floor(Math.random() * 100000),
      jatosFileName: "study.jzip",
      buildHash: overrides.buildHash ?? `build-${unique()}`,
      step1Completed: true,
      step2Completed: true,
      step3Completed: true,
    },
  })
}

/** Approves a snapshot holding `variables` on the upload, the way approving an extraction does. */
export async function approveSnapshot(
  uploadId: number,
  variables: FixtureVariable[],
  options: { setStep4?: boolean } = {}
): Promise<number> {
  const dataset = await db.pilotDatasetSnapshot.create({
    data: {
      jatosStudyUploadId: uploadId,
      pilotDatasetHash: `dataset-${unique()}`,
      pilotRunCount: 1,
      pilotRunIds: [1],
      markerTokens: ["pilot:marker"],
    },
  })
  const snapshot = await db.extractionSnapshot.create({
    data: {
      jatosStudyUploadId: uploadId,
      pilotDatasetSnapshotId: dataset.id,
      status: "APPROVED",
      approvedAt: new Date(),
      extractorVersion: "test",
      variables: {
        create: variables.map((variable, position) => ({
          variableKey: variable.variableKey,
          variableName: variable.variableName ?? variable.dslKey.split(".").pop()!,
          dslKey: variable.dslKey,
          type: variable.type ?? "number",
          position,
        })),
      },
    },
  })
  await db.jatosStudyUpload.update({
    where: { id: uploadId },
    data: {
      approvedExtractionId: snapshot.id,
      ...(options.setStep4 === false ? {} : { step4Completed: true }),
    },
  })
  return snapshot.id
}

/** Writes a codebook row directly, as if the researcher had saved it against `reviewedSnapshotId`. */
export async function createCodebook(
  studyId: number,
  options: {
    reviewedSnapshotId: number | null
    entries: Array<FixtureVariable & { description?: string | null; personalData?: boolean }>
    groups?: Array<{ groupKey: string; description?: string | null }>
  }
) {
  return db.codebook.create({
    data: {
      studyId,
      reviewedSnapshotId: options.reviewedSnapshotId,
      entries: {
        create: options.entries.map((entry) => ({
          variableKey: entry.variableKey,
          variableName: entry.variableName ?? entry.dslKey.split(".").pop()!,
          dslKey: entry.dslKey,
          description:
            entry.description === undefined ? `${entry.dslKey} description` : entry.description,
          personalData: entry.personalData ?? false,
        })),
      },
      groups: {
        create: (options.groups ?? []).map((group) => ({
          groupKey: group.groupKey,
          description: group.description === undefined ? "group description" : group.description,
        })),
      },
    },
  })
}

export async function createTemplate(
  studyId: number,
  options: { reviewedSnapshotId: number | null; names: string[]; content?: string }
) {
  return db.feedbackTemplate.create({
    data: {
      studyId,
      reviewedSnapshotId: options.reviewedSnapshotId,
      content: options.content ?? options.names.map((name) => `{{ var:${name} }}`).join(" "),
      requiredVariableNames: options.names,
    },
  })
}

export async function readFlags(uploadId: number) {
  return db.jatosStudyUpload.findUniqueOrThrow({
    where: { id: uploadId },
    select: {
      step1Completed: true,
      step2Completed: true,
      step3Completed: true,
      step4Completed: true,
      step5Completed: true,
      step6Completed: true,
      approvedExtractionId: true,
    },
  })
}

export async function deleteFixtures(prefix: string) {
  await db.study.deleteMany({ where: { title: { startsWith: prefix } } })
  await db.user.deleteMany({ where: { email: { startsWith: prefix } } })
}
