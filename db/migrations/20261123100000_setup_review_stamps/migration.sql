-- Setup steps 5 (codebook) and 6 (feedback template) are now derived from the stored artifacts.
-- A save stamps the snapshot it was reviewed against; the artifact only counts as reviewed while
-- the stamp equals the approved snapshot of the latest upload.

-- AlterTable
ALTER TABLE "public"."Codebook" ADD COLUMN     "reviewedSnapshotId" INTEGER;

-- AlterTable
ALTER TABLE "public"."FeedbackTemplate" ADD COLUMN     "reviewedSnapshotId" INTEGER;

-- CreateIndex
CREATE INDEX "Codebook_reviewedSnapshotId_idx" ON "public"."Codebook"("reviewedSnapshotId");

-- CreateIndex
CREATE INDEX "FeedbackTemplate_reviewedSnapshotId_idx" ON "public"."FeedbackTemplate"("reviewedSnapshotId");

-- AddForeignKey
ALTER TABLE "public"."FeedbackTemplate" ADD CONSTRAINT "FeedbackTemplate_reviewedSnapshotId_fkey" FOREIGN KEY ("reviewedSnapshotId") REFERENCES "public"."ExtractionSnapshot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "public"."Codebook" ADD CONSTRAINT "Codebook_reviewedSnapshotId_fkey" FOREIGN KEY ("reviewedSnapshotId") REFERENCES "public"."ExtractionSnapshot"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Studies that already finished a step keep it: stamp their artifact with the snapshot that is
-- approved today, so this migration does not flip any study to incomplete by itself. Studies whose
-- step is not complete stay unstamped (never reviewed).
UPDATE "public"."Codebook" c
SET "reviewedSnapshotId" = u."approvedExtractionId"
FROM (
  SELECT DISTINCT ON ("studyId") "studyId", "approvedExtractionId", "step5Completed"
  FROM "public"."JatosStudyUpload"
  ORDER BY "studyId", "createdAt" DESC, "id" DESC
) u
WHERE u."studyId" = c."studyId"
  AND u."step5Completed" = true
  AND u."approvedExtractionId" IS NOT NULL;

UPDATE "public"."FeedbackTemplate" t
SET "reviewedSnapshotId" = u."approvedExtractionId"
FROM (
  SELECT DISTINCT ON ("studyId") "studyId", "approvedExtractionId", "step6Completed"
  FROM "public"."JatosStudyUpload"
  ORDER BY "studyId", "createdAt" DESC, "id" DESC
) u
WHERE u."studyId" = t."studyId"
  AND u."step6Completed" = true
  AND u."approvedExtractionId" IS NOT NULL;

-- A build that matches an older upload (not the latest) is imported as a new upload row, so the
-- unique (studyId, buildHash) pair becomes a plain index.
-- DropIndex
DROP INDEX "public"."JatosStudyUpload_studyId_buildHash_key";

-- CreateIndex
CREATE INDEX "JatosStudyUpload_studyId_buildHash_idx" ON "public"."JatosStudyUpload"("studyId", "buildHash");
