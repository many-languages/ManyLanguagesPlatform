"use client"

import Modal from "@/src/components/ui/Modal"
import { AsyncButton } from "@/src/components/ui/AsyncButton"

interface ReapproveExtractionModalProps {
  open: boolean
  /** DSL names the new approval adds to the extracted variables. */
  added: string[]
  /** DSL names the new approval drops from the extracted variables. */
  removed: string[]
  /** The study is open for participants right now. */
  isLive: boolean
  onConfirm: () => Promise<void>
  onCancel: () => void
}

function VariableList({ title, names }: { title: string; names: string[] }) {
  if (names.length === 0) return null
  return (
    <div>
      <div className="font-semibold">{title}</div>
      <div className="text-sm break-words">{names.join(", ")}</div>
    </div>
  )
}

/**
 * Asks before approving an extraction that changes which variables exist. Approving moves the
 * study back to a state where the codebook and the feedback have to be reviewed again, which
 * keeps new participants out until the researcher has done that.
 */
export default function ReapproveExtractionModal({
  open,
  added,
  removed,
  isLive,
  onConfirm,
  onCancel,
}: ReapproveExtractionModalProps) {
  return (
    <Modal open={open}>
      <div className="space-y-4">
        <h3 className="text-lg font-semibold">Approve the updated variables?</h3>
        <VariableList title="New variables" names={added} />
        <VariableList title="Variables no longer extracted" names={removed} />
        <p className="text-sm">
          After approving, review your codebook (Step 5) and your feedback template (Step 6) again.
          {isLive
            ? " Until you have, new participants cannot join and downloads are paused. Participants who already finished keep their feedback unless your template uses a variable that was removed."
            : ""}
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Cancel
          </button>
          <AsyncButton onClick={onConfirm} loadingText="Approving" className="btn btn-primary">
            Approve updated variables
          </AsyncButton>
        </div>
      </div>
    </Modal>
  )
}
