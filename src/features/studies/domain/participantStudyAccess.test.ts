import { describe, expect, it } from "vitest"
import {
  participantMayRunStudy,
  participantMayViewStudyPage,
  studyAcceptsNewParticipants,
} from "./participantStudyAccess"

describe("participantMayViewStudyPage", () => {
  it("shows the page for everyone while setup is complete", () => {
    expect(participantMayViewStudyPage({ setupComplete: true, completed: false })).toBe(true)
    expect(participantMayViewStudyPage({ setupComplete: true, completed: true })).toBe(true)
  })

  it("keeps the page for participants who already finished when setup is incomplete", () => {
    expect(participantMayViewStudyPage({ setupComplete: false, completed: true })).toBe(true)
  })

  it("only shows the notice to everyone else when setup is incomplete", () => {
    expect(participantMayViewStudyPage({ setupComplete: false, completed: false })).toBe(false)
  })
})

describe("participantMayRunStudy", () => {
  it("allows an active participant on an open, fully set up study", () => {
    expect(participantMayRunStudy({ setupComplete: true, active: true, status: "OPEN" })).toBe(true)
  })

  it("blocks everyone while setup is incomplete, even finished participants", () => {
    expect(participantMayRunStudy({ setupComplete: false, active: true, status: "OPEN" })).toBe(
      false
    )
  })

  it("still respects paused participants and closed studies", () => {
    expect(participantMayRunStudy({ setupComplete: true, active: false, status: "OPEN" })).toBe(
      false
    )
    expect(participantMayRunStudy({ setupComplete: true, active: true, status: "CLOSED" })).toBe(
      false
    )
  })
})

describe("studyAcceptsNewParticipants", () => {
  it("follows setup completeness", () => {
    expect(studyAcceptsNewParticipants({ setupComplete: true })).toBe(true)
    expect(studyAcceptsNewParticipants({ setupComplete: false })).toBe(false)
  })
})
