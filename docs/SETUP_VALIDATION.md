# Setup validation

How the platform decides that a study's setup is complete, and what that decision controls.

## Two kinds of steps

Setup has six steps whose completion is stored as flags (`step1Completed` … `step6Completed`) on
the study's **latest upload** (`JatosStudyUpload`).

- **Steps 1–4 are things the researcher does:** general info, importing the JATOS study, running a
  pilot, approving the extracted variables. Their flags are written when they happen.
- **Steps 5 and 6 are derived.** They only mean something relative to the snapshot approved in
  step 4, so they are computed from the stored codebook, feedback template and snapshot by
  `evaluateSetup` (`src/features/studies/domain/setup/evaluateSetup.ts`, pure, no I/O).

`recomputeSetupFlags` (`src/features/studies/server/setupEvaluation.ts`) is the only writer of
`step5Completed` and `step6Completed`. Every change that can affect them calls it inside its own
transaction: saving the codebook, saving the feedback template and approving an extraction. It
locks the upload row first, so concurrent changes are evaluated one after the other.
`setupFlagWriters.test.ts` fails if any other code writes steps 4, 5 or 6.

## Review stamps

`Codebook.reviewedSnapshotId` and `FeedbackTemplate.reviewedSnapshotId` record which extraction
snapshot the researcher last saved the artifact against. An artifact counts as reviewed only while
its stamp equals the approved snapshot of the latest upload.

- A changed build creates a new upload with a new snapshot, so everything is unreviewed again even
  if the variable keys are the same. The codebook and template are per study and stay prefilled.
- Approving a new snapshot **carries the stamps forward** when the variables (key and type) are
  unchanged, for example after more pilot runs on the same paths. Nothing new needs reviewing.
- If the variables changed, the stamps stay behind and the researcher has to save again.

## Issues

`evaluateSetup` returns typed issues (`setupIssues.ts`), each naming the step that fixes it.
`describeSetupIssue` turns them into researcher-facing text.

| Issue                                                                  | Step | Withholds feedback from finished participants |
| ---------------------------------------------------------------------- | ---- | --------------------------------------------- |
| `extraction.missing`, `extraction.no_variables`                        | 4    | no (see below)                                |
| `codebook.not_reviewed`, `uncovered_variables`, `missing_descriptions` | 5    | no                                            |
| `feedback.not_reviewed`                                                | 6    | no                                            |
| `feedback.missing_variables`, `personal_data`, `unreviewed_variables`  | 6    | yes                                           |

Without an approved extraction every variable a template uses counts as missing, so a template
that uses variables is withheld by `feedback.missing_variables` and one that uses none is still
shown. Any issue keeps setup incomplete. A template that is only waiting for a re-review keeps being
served, because everything it uses still exists, is described and is not personal data.

## What an incomplete setup controls

| Where                                 | Behavior                                                       |
| ------------------------------------- | -------------------------------------------------------------- |
| New participants (Explore, join, run) | Blocked server-side and in the UI                              |
| Launching a study                     | Refused server-side; pausing is always allowed                 |
| Raw and cleaned downloads             | Blocked server-side and disabled in the UI                     |
| Participants who finished             | Keep their feedback unless a feedback-withholding issue exists |
| Researcher study page                 | Lists the issues; participants and results stay visible        |

## Notification

When a save or an approval takes a study that is **open for participants** from complete to
incomplete, every researcher of the study gets one in-app notification (`studySetupNeedsAttention`)
listing what is left and linking to the study page. It is sent after the change has committed
(`notifySetupNeedsAttention`), only on that transition, and never fails the save that caused it.
A study that is closed, archived, or was not complete before sends nothing.

Participant feedback is decided live from the evaluation (`loadParticipantFeedback`), not from the
stored flags, so a stale flag can never expose personal data.

## Uploads

Importing the same build as the latest upload updates that row and changes nothing else. Any other
build, including an older one uploaded before, is a new upload row with fresh flags. An upload is
refused outright once participants have responded.

## Deploying a change to the rules

Run `npm run report:setup-issues` before deploying, and `-- --apply` after. See the release
runbook.
