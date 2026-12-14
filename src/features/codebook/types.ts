import type { StudyWithRelations } from "@/src/features/studies/types"

export type { UpdateVariableCodebookResult } from "./server/updateVariableCodebook"

export interface VariableCodebookEntry {
  id: number
  variableKey: string
  variableName: string
  dslKey: string
  type: string | null
  examples: CodebookVariableExample[]
  description: string | null
  personalData: boolean
}

export type CodebookVariableExample = { value: string; sourcePath: string }

export interface CodebookGroupEntry {
  groupKey: string
  description: string
}

export interface CodebookInitialVariable {
  id: number
  variableKey: string
  variableName: string
  dslKey: string
  type: string | null
  examples: CodebookVariableExample[] | null
  description: string | null
  personalData: boolean
}

export interface CodebookInitialGroup {
  groupKey: string
  description: string | null
}

export interface CodebookContentSnapshot {
  status?: "VALID" | "INVALID" | "NO_CODEBOOK" | "NO_EXTRACTION" | null
  missingKeys?: string[] | null
  extraKeys?: string[] | null
  /** Snapshot the codebook was last saved against; null when it was never reviewed. */
  reviewedSnapshotId?: number | null
  /** What changed between that snapshot and the approved one, when they differ. */
  changesSinceReview?: { added: string[]; removed: string[] } | null
}

export interface CodebookStepState {
  disableNext: boolean
  nextTooltip?: string
}

export interface CodebookContentRef {
  saveCodebook: () => Promise<boolean>
}

export interface CodebookContentProps {
  initialVariables: CodebookInitialVariable[]
  initialGroups: CodebookInitialGroup[]
  codebook: CodebookContentSnapshot | null
  approvedExtractionId: number | null
  study: StudyWithRelations
  onStepStateChange?: (state: CodebookStepState) => void
}
