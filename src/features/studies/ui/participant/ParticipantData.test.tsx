import React from "react"
import { beforeEach, describe, expect, it, vi } from "vitest"

// Vitest compiles JSX with the classic runtime here, so components expect a global React
;(globalThis as { React?: typeof React }).React = React

const mocks = vi.hoisted(() => ({
  getStudyParticipantRsc: vi.fn(),
  checkParticipantCompletionAction: vi.fn(),
  getParticipantRunStarted: vi.fn(),
}))

vi.mock("../../server/getStudyParticipant", () => ({
  getStudyParticipantRsc: mocks.getStudyParticipantRsc,
}))
vi.mock("../../server/getParticipantRunStarted", () => ({
  getParticipantRunStarted: mocks.getParticipantRunStarted,
}))
vi.mock("@/src/features/feedback/index.server", () => ({
  ParticipantFeedbackData: function ParticipantFeedbackData() {
    return null
  },
  checkParticipantCompletionAction: mocks.checkParticipantCompletionAction,
}))

import { ParticipantFeedbackData } from "@/src/features/feedback/index.server"
import RunStudyButton from "../shared/RunStudyButton"
import StudyInformationCard from "../shared/StudyInformationCard"
import ParticipantData from "./ParticipantData"
import ParticipantRunStatusCard from "./ParticipantRunStatusCard"

const NOT_ACCEPTING = "This study is not currently accepting participants."

type Props = React.ComponentProps<typeof ParticipantData>

function study(opts: {
  setupComplete: boolean
  workerType: "SINGLE" | "MULTIPLE"
}): Props["study"] {
  return {
    status: "OPEN",
    contactEmail: "researcher@example.com",
    researchers: [{ user: { email: "researcher@example.com" } }],
    latestJatosStudyUpload: {
      jatosStudyId: 11,
      jatosWorkerType: opts.workerType,
      step1Completed: true,
      step2Completed: true,
      step3Completed: true,
      step4Completed: true,
      // e.g. a larger pilot was approved on the live study and the codebook is not updated yet
      step5Completed: opts.setupComplete,
      step6Completed: true,
    },
  } as unknown as Props["study"]
}

// Follows every prop, not just children: the run button is handed to the info card as `actions`
function walk(node: unknown, visit: (element: React.ReactElement) => void) {
  if (Array.isArray(node)) {
    node.forEach((child) => walk(child, visit))
  } else if (React.isValidElement(node)) {
    visit(node)
    Object.values(node.props as Record<string, unknown>).forEach((value) => walk(value, visit))
  }
}

function inspect(tree: React.ReactNode) {
  const elements: React.ReactElement[] = []
  const text: string[] = []
  walk(tree, (element) => elements.push(element))
  const collectText = (node: React.ReactNode) => {
    if (typeof node === "string") text.push(node)
    else if (Array.isArray(node)) node.forEach(collectText)
    else if (React.isValidElement(node)) {
      collectText((node.props as { children?: React.ReactNode }).children)
    }
  }
  collectText(tree)
  return {
    text: text.join(" "),
    hasFeedback: elements.some((element) => element.type === ParticipantFeedbackData),
    hasInfoCard: elements.some((element) => element.type === StudyInformationCard),
    runButton: elements.find((element) => element.type === RunStudyButton),
    statusCard: elements.find((element) => element.type === ParticipantRunStatusCard),
  }
}

const participant = {
  pseudonym: "alice-pseudonym",
  active: true,
  payed: false,
  jatosRunUrl: "https://jatos.example/publix/abc",
}

async function render(opts: { setupComplete: boolean; workerType?: "SINGLE" | "MULTIPLE" }) {
  const tree = await ParticipantData({
    studyId: 7,
    study: study({ setupComplete: opts.setupComplete, workerType: opts.workerType ?? "SINGLE" }),
  })
  return inspect(tree)
}

describe("ParticipantData while setup is incomplete", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getStudyParticipantRsc.mockResolvedValue(participant)
    mocks.checkParticipantCompletionAction.mockResolvedValue({ success: true, completed: true })
    mocks.getParticipantRunStarted.mockResolvedValue(false)
  })

  it("keeps the completion state and feedback for a participant who already finished", async () => {
    const page = await render({ setupComplete: false })

    expect(page.text).not.toContain(NOT_ACCEPTING)
    expect(page.statusCard?.props).toMatchObject({ tone: "success", title: "Study Completed" })
    expect(page.hasFeedback).toBe(true)
  })

  it("does not let a finished participant on a reusable link start another run", async () => {
    const page = await render({ setupComplete: false, workerType: "MULTIPLE" })

    expect(page.hasFeedback).toBe(true)
    expect(page.runButton?.props).toMatchObject({ isActive: false })
  })

  it("keeps the study page for a joined participant who has not finished, with the run button disabled", async () => {
    mocks.checkParticipantCompletionAction.mockResolvedValue({ success: true, completed: false })

    const page = await render({ setupComplete: false })

    // The disabled button's tooltip explains it, so there is no separate notice
    expect(page.text).not.toContain(NOT_ACCEPTING)
    expect(page.hasInfoCard).toBe(true)
    expect(page.runButton?.props).toMatchObject({ isActive: false })
  })

  it("shows the notice with the contact to someone who has not joined, without asking JATOS", async () => {
    mocks.getStudyParticipantRsc.mockResolvedValue(null)

    const page = await render({ setupComplete: false })

    expect(page.text).toContain(NOT_ACCEPTING)
    expect(page.text).toContain("researcher@example.com")
    expect(page.hasInfoCard).toBe(false)
    expect(page.hasFeedback).toBe(false)
    expect(mocks.checkParticipantCompletionAction).not.toHaveBeenCalled()
  })
})

describe("ParticipantData with a complete setup", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getStudyParticipantRsc.mockResolvedValue(participant)
    mocks.checkParticipantCompletionAction.mockResolvedValue({ success: true, completed: true })
    mocks.getParticipantRunStarted.mockResolvedValue(false)
  })

  it("is unchanged: reusable-link participants can run again", async () => {
    const page = await render({ setupComplete: true, workerType: "MULTIPLE" })

    expect(page.text).not.toContain(NOT_ACCEPTING)
    expect(page.hasFeedback).toBe(true)
    expect(page.runButton?.props).toMatchObject({ isActive: true })
  })

  it("is unchanged: someone who has not joined is told so", async () => {
    mocks.getStudyParticipantRsc.mockResolvedValue(null)

    const page = await render({ setupComplete: true })

    expect(page.text).toContain("You have not joined this study yet.")
  })
})
