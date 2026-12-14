#!/usr/bin/env npx tsx
/**
 * Compares the stored setup flags (steps 5 and 6) of every study with what the setup evaluation
 * derives from the study's snapshot, codebook and feedback template.
 *
 * Run it before deploying a change to the evaluation rules, and once after deploying. Studies that
 * are open for participants and would flip to incomplete stop accepting new participants, so look
 * at that list before you apply anything.
 *
 *   npm run report:setup-issues            # read-only report
 *   npm run report:setup-issues -- --apply # also write the evaluated flags
 */

import db from "db"
import { feedbackWithholdingIssues } from "../src/features/studies/domain/setup/setupIssues"
import {
  evaluateStudySetup,
  recomputeSetupFlags,
} from "../src/features/studies/server/setupEvaluation"

type Row = {
  id: number
  title: string
  status: string
  stored: { step5: boolean; step6: boolean }
  evaluated: { step5: boolean; step6: boolean }
  issueCodes: string[]
  feedbackWithheld: boolean
}

const changed = (row: Row) =>
  row.stored.step5 !== row.evaluated.step5 || row.stored.step6 !== row.evaluated.step6

const arrow = (from: boolean, to: boolean) => (from === to ? String(to) : `${from} -> ${to}`)

async function collectRows(): Promise<Row[]> {
  const studies = await db.study.findMany({
    where: { archived: false },
    orderBy: { id: "asc" },
    select: {
      id: true,
      title: true,
      status: true,
      jatosStudyUploads: {
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 1,
        select: { step5Completed: true, step6Completed: true },
      },
    },
  })

  const rows: Row[] = []
  for (const study of studies) {
    const upload = study.jatosStudyUploads[0]
    if (!upload) continue // no upload yet: nothing has been set up
    const evaluation = await evaluateStudySetup(study.id)
    rows.push({
      id: study.id,
      title: study.title,
      status: study.status,
      stored: { step5: upload.step5Completed, step6: upload.step6Completed },
      evaluated: { step5: evaluation.step5Completed, step6: evaluation.step6Completed },
      issueCodes: evaluation.issues.map((issue) => issue.code),
      feedbackWithheld: feedbackWithholdingIssues(evaluation.issues).length > 0,
    })
  }
  return rows
}

function printRow(row: Row) {
  console.log(
    `  #${row.id} "${row.title}" [${row.status}]  step 5: ${arrow(
      row.stored.step5,
      row.evaluated.step5
    )}, step 6: ${arrow(row.stored.step6, row.evaluated.step6)}`
  )
  if (row.issueCodes.length > 0) console.log(`      ${row.issueCodes.join(", ")}`)
}

async function main() {
  const apply = process.argv.includes("--apply")
  const rows = await collectRows()
  const differing = rows.filter(changed)
  const liveLosingSetup = differing.filter(
    (row) =>
      row.status === "OPEN" &&
      (row.stored.step5 || row.stored.step6) &&
      !(row.evaluated.step5 && row.evaluated.step6)
  )
  const liveWithheld = rows.filter((row) => row.status === "OPEN" && row.feedbackWithheld)

  console.log(`Checked ${rows.length} studies with an upload (archived studies are skipped).\n`)

  console.log(`Stored flags that differ from the evaluation: ${differing.length}`)
  differing.forEach(printRow)

  console.log(
    `\nOpen studies that would stop accepting new participants: ${liveLosingSetup.length}`
  )
  liveLosingSetup.forEach(printRow)

  console.log(
    `\nOpen studies whose finished participants would see the maintenance message instead of feedback: ${liveWithheld.length}`
  )
  liveWithheld.forEach(printRow)

  if (!apply) {
    console.log("\nRead-only run. Pass --apply to write the evaluated flags.")
    return
  }

  for (const row of differing) {
    await db.$transaction((tx) => recomputeSetupFlags(tx, row.id))
  }
  console.log(`\nWrote the evaluated flags for ${differing.length} studies.`)
}

main()
  .catch((error) => {
    console.error(error)
    process.exitCode = 1
  })
  .finally(() => db.$disconnect())
