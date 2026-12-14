import db, { Prisma } from "db"
import { getAllPilotResultsRsc } from "./getAllPilotResults"
import { withStudyAccess } from "./withStudyAccess"
import { withStudyWriteAccess } from "./withStudyWriteAccess"
import { extractVariableBundleFromResults } from "../domain/variables/utils/extractVariable"
import { DEFAULT_EXTRACTION_CONFIG } from "../domain/variables/types"
import { isFinishedResult } from "@/src/lib/jatos/utils/findStudyResultIdByComment"
import { extractionBundleCache } from "../domain/setup/extractionBundleCache"
import {
  EXTRACTOR_VERSION,
  buildCacheKey,
  buildPilotDatasetHash,
  hashJson,
} from "../domain/setup/extractionCache"
import {
  serializeExtractionBundle,
  type SerializedExtractionBundle,
} from "../domain/setup/serializeExtractionBundle"
import { carryReviewStampsForward, lockUploadRow, recomputeSetupFlags } from "./setupEvaluation"
import { notifySetupNeedsAttention } from "./notifySetupNeedsAttention"
import { isStudySetupComplete } from "./studySetupStatus"

function buildExtractionOutputHash(
  bundle: ReturnType<typeof extractVariableBundleFromResults>
): string {
  const variables = bundle.variables
    .map((variable) => ({
      variableKey: variable.variableKey,
      variableName: variable.variableName,
      type: variable.type,
      occurrences: variable.occurrences,
      dataStructure: variable.dataStructure,
      componentIds: [...variable.componentIds].sort((a, b) => a - b),
      flags: [...variable.flags].sort(),
      depth: variable.depth,
      isTopLevel: variable.isTopLevel,
    }))
    .sort((a, b) => a.variableKey.localeCompare(b.variableKey))

  return hashJson({ variables })
}

export type RunExtractionResult = {
  bundle: SerializedExtractionBundle
}

export async function runExtraction(input: {
  studyId: number
  includeDiagnostics?: boolean
}): Promise<RunExtractionResult> {
  return withStudyAccess(input.studyId, async () => {
    const study = await db.study.findUnique({
      where: { id: input.studyId },
      select: {
        id: true,
        jatosStudyUploads: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: { id: true },
        },
      },
    })

    if (!study) {
      throw new Error("Study not found")
    }

    const latestUpload = study.jatosStudyUploads[0] ?? null
    if (!latestUpload) {
      throw new Error("No JATOS upload found for this study")
    }

    const includeDiagnostics = input.includeDiagnostics ?? true
    const pilotResults = await getAllPilotResultsRsc(input.studyId)
    if (pilotResults.length === 0) {
      throw new Error("No pilot results found for this study upload")
    }

    const runIds = pilotResults.map((result) => result.id).sort((a, b) => a - b)
    const pilotDatasetHash = buildPilotDatasetHash(latestUpload.id, runIds)
    const cacheKey = buildCacheKey({
      scopeId: latestUpload.id,
      pilotDatasetHash,
      includeDiagnostics,
    })

    let bundle = await extractionBundleCache.get(cacheKey)
    if (!bundle) {
      bundle = extractVariableBundleFromResults(pilotResults, DEFAULT_EXTRACTION_CONFIG, {
        diagnostics: includeDiagnostics,
      })
      await extractionBundleCache.set(cacheKey, bundle)
    }

    return { bundle: serializeExtractionBundle(bundle) }
  })
}

export async function approveExtraction(input: {
  studyId: number
}): Promise<{ extractionSnapshotId: number; variableCount: number }> {
  return withStudyWriteAccess(input.studyId, async () => {
    const study = await db.study.findUnique({
      where: { id: input.studyId },
      select: {
        id: true,
        jatosStudyUploads: {
          orderBy: { createdAt: "desc" },
          take: 1,
          select: {
            id: true,
            pilotLinks: { select: { markerToken: true } },
          },
        },
      },
    })

    if (!study) {
      throw new Error("Study not found")
    }

    const latestUpload = study.jatosStudyUploads[0] ?? null
    if (!latestUpload) {
      throw new Error("No JATOS upload found for this study")
    }

    const pilotResults = await getAllPilotResultsRsc(input.studyId)
    if (pilotResults.length === 0) {
      throw new Error("No pilot results found for this study upload")
    }

    const runIds = pilotResults.map((result) => result.id).sort((a, b) => a - b)
    const pilotDatasetHash = buildPilotDatasetHash(latestUpload.id, runIds)
    const cacheKey = buildCacheKey({
      scopeId: latestUpload.id,
      pilotDatasetHash,
      includeDiagnostics: true,
    })

    let bundle = await extractionBundleCache.get(cacheKey)
    if (!bundle) {
      bundle = extractVariableBundleFromResults(pilotResults, DEFAULT_EXTRACTION_CONFIG)
      await extractionBundleCache.set(cacheKey, bundle)
    }

    const extractionConfigHash = hashJson(DEFAULT_EXTRACTION_CONFIG)
    const outputHash = buildExtractionOutputHash(bundle)
    // Summary describes the runs the extraction actually used, so it follows the same filter.
    // The pilot dataset snapshot above keeps every run id: a run finishing later must still
    // read as a change to the pilot data.
    const extractedRuns = DEFAULT_EXTRACTION_CONFIG.includeUnfinishedRuns
      ? pilotResults
      : pilotResults.filter(isFinishedResult)
    const structureSummary = {
      componentCount: extractedRuns.reduce(
        (count, result) => count + result.componentResults.length,
        0
      ),
      runCount: extractedRuns.length,
    }
    const aggregates = {
      variableCount: bundle.variables.length,
      observationCount: bundle.observations.length,
    }

    const wasComplete = await isStudySetupComplete(input.studyId)

    const approved = await db.$transaction(async (tx) => {
      const pilotDatasetSnapshot = await tx.pilotDatasetSnapshot.upsert({
        where: {
          jatosStudyUploadId_pilotDatasetHash: {
            jatosStudyUploadId: latestUpload.id,
            pilotDatasetHash,
          },
        },
        create: {
          jatosStudyUploadId: latestUpload.id,
          pilotDatasetHash,
          pilotRunCount: runIds.length,
          pilotRunIds: runIds,
          markerTokens: latestUpload.pilotLinks.map((link) => link.markerToken),
        },
        update: {
          pilotRunCount: runIds.length,
          pilotRunIds: runIds,
          markerTokens: latestUpload.pilotLinks.map((link) => link.markerToken),
        },
      })

      const existingSnapshot = await tx.extractionSnapshot.findFirst({
        where: {
          jatosStudyUploadId: latestUpload.id,
          status: "APPROVED",
          pilotDatasetSnapshotId: pilotDatasetSnapshot.id,
          extractorVersion: EXTRACTOR_VERSION,
          extractorConfigHash: extractionConfigHash,
          outputHash,
        },
        select: { id: true },
      })

      const extractionSnapshot =
        existingSnapshot ??
        (await tx.extractionSnapshot.create({
          data: {
            jatosStudyUploadId: latestUpload.id,
            status: "APPROVED",
            approvedAt: new Date(),
            pilotDatasetSnapshotId: pilotDatasetSnapshot.id,
            extractorVersion: EXTRACTOR_VERSION,
            extractorConfigHash: extractionConfigHash,
            outputHash,
            structureSummary,
            aggregates,
          },
          select: { id: true },
        }))

      if (!existingSnapshot && bundle.variables.length > 0) {
        await tx.studyVariable.createMany({
          data: bundle.variables.map((variable, index) => ({
            extractionSnapshotId: extractionSnapshot.id,
            position: index,
            variableKey: variable.variableKey,
            variableName: variable.variableName,
            dslKey: variable.dslKey,
            type: variable.type,
            examples: variable.examples as unknown as Prisma.InputJsonValue,
          })),
        })
      }

      await lockUploadRow(tx, latestUpload.id)
      const { approvedExtractionId: previousSnapshotId } =
        await tx.jatosStudyUpload.findUniqueOrThrow({
          where: { id: latestUpload.id },
          select: { approvedExtractionId: true },
        })

      await tx.jatosStudyUpload.update({
        where: { id: latestUpload.id },
        data: {
          approvedExtractionId: extractionSnapshot.id,
          step4Completed: true,
        },
      })

      // Steps 5 and 6 follow from the new snapshot: reviews carry over only when the variables
      // are unchanged, and everything the new snapshot breaks is flagged by the recompute.
      await carryReviewStampsForward(tx, {
        studyId: input.studyId,
        previousSnapshotId,
        nextSnapshotId: extractionSnapshot.id,
      })
      await recomputeSetupFlags(tx, input.studyId)

      return {
        extractionSnapshotId: extractionSnapshot.id,
        variableCount: bundle.variables.length,
      }
    })

    await notifySetupNeedsAttention(input.studyId, { wasComplete })
    return approved
  })
}
