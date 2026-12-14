// @vitest-environment jsdom
import React, { act } from "react"
// @types/react-dom is not installed in this project, so this import is untyped
// @ts-ignore
import { createRoot } from "react-dom/client"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), prefetch: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/studies/1",
}))
vi.mock("next/link", () => ({
  default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}))
vi.mock("@/src/components/ui/NavigationButton", () => ({
  NavigationButton: ({
    href,
    children,
    disabled,
  }: {
    href: string
    children: React.ReactNode
    disabled?: boolean
  }) => (
    <a href={href} data-testid="continue" aria-disabled={disabled}>
      {children}
    </a>
  ),
}))

import SetupProgressCard from "./SetupProgressCard"
import type { SetupIssue } from "../../../domain/setup/setupIssues"
import type { StudyWithMinimalRelations } from "../../../domain/setup/setupStatus"

// Vitest compiles JSX with the classic runtime here, so components expect a global React
;(globalThis as { React?: typeof React }).React = React
;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

type Root = { render(node: React.ReactNode): void; unmount(): void }

const studyWithFlags = (flags: Partial<Record<`step${1 | 2 | 3 | 4 | 5 | 6}Completed`, boolean>>) =>
  ({
    id: 1,
    latestJatosStudyUpload: {
      step1Completed: true,
      step2Completed: true,
      step3Completed: true,
      step4Completed: true,
      step5Completed: true,
      step6Completed: true,
      ...flags,
    },
  } as StudyWithMinimalRelations)

const issue = (code: SetupIssue["code"], step: SetupIssue["step"], variableNames: string[] = []) =>
  ({ code, step, variableNames } as SetupIssue)

describe("SetupProgressCard", () => {
  let container: HTMLDivElement
  let root: Root

  const render = async (props: React.ComponentProps<typeof SetupProgressCard>) => {
    await act(async () => {
      root.render(<SetupProgressCard {...props} />)
    })
  }
  const text = () => container.textContent ?? ""
  const stepItem = (name: string) =>
    Array.from(container.querySelectorAll("li.step")).find((li) => li.textContent?.includes(name))

  beforeEach(() => {
    container = document.createElement("div")
    document.body.appendChild(container)
    root = createRoot(container)
  })

  afterEach(async () => {
    await act(async () => root.unmount())
    container.remove()
  })

  describe("a live study whose codebook and feedback need another look", () => {
    const study = studyWithFlags({ step5Completed: false, step6Completed: false })
    const issues = [
      issue("codebook.not_reviewed", 5),
      issue("codebook.uncovered_variables", 5, ["followUp.email"]),
      issue("feedback.not_reviewed", 6),
    ]

    it("says what is wrong and what that means for participants, instead of blaming a JATOS update", async () => {
      await render({ study, issues, isLive: true })

      expect(text()).toContain("Your study is open but needs attention")
      expect(text()).toContain("New participants cannot join and downloads are paused")
      expect(text()).toContain("These variables have no codebook entry yet: followUp.email")
      expect(text()).not.toContain("after the JATOS study was updated")
    })

    it("links each issue to the step that fixes it", async () => {
      await render({ study, issues, isLive: true })

      const hrefs = Array.from(container.querySelectorAll("ul a")).map((a) =>
        a.getAttribute("href")
      )
      expect(hrefs).toContain("/studies/1/setup/step5?edit=true&returnTo=study")
      expect(hrefs).toContain("/studies/1/setup/step6?edit=true&returnTo=study")
    })

    it("keeps the Continue Setup button, pointing at the first step that is not complete", async () => {
      await render({ study, issues, isLive: true })

      const button = container.querySelector("[data-testid=continue]")
      expect(button?.textContent).toBe("Continue Setup")
      expect(button?.getAttribute("href")).toBe("/studies/1/setup/step5")
    })

    it("lets the researcher open the steps that need attention from the step indicator", async () => {
      await render({ study, issues, isLive: true })

      expect(stepItem("Codebook")?.getAttribute("title")).toBe("Needs your attention")
      expect(stepItem("Feedback")?.getAttribute("title")).toBe("Needs your attention")
      expect(stepItem("Debug")?.getAttribute("title")).toBe("Click to edit")
    })

    it("does not tell finished participants anything about feedback while it is still served", async () => {
      await render({ study, issues, isLive: true })

      expect(text()).not.toContain("maintenance message")
    })
  })

  it("tells the researcher when finished participants see a maintenance message instead of feedback", async () => {
    await render({
      study: studyWithFlags({ step6Completed: false }),
      issues: [issue("feedback.personal_data", 6, ["email"])],
      isLive: true,
    })

    expect(text()).toContain("maintenance message instead of their")
    expect(text()).toContain("email")
  })

  it("does not describe consequences for a study that is not open yet", async () => {
    await render({
      study: studyWithFlags({ step5Completed: false, step6Completed: false }),
      issues: [issue("codebook.not_reviewed", 5), issue("feedback.not_reviewed", 6)],
      isLive: false,
    })

    expect(text()).toContain("Finish these to complete setup.")
    expect(text()).not.toContain("New participants cannot join")
  })

  it("keeps the plain message while the researcher is still working through steps 1 to 4", async () => {
    await render({
      study: studyWithFlags({
        step4Completed: false,
        step5Completed: false,
        step6Completed: false,
      }),
      issues: [issue("extraction.missing", 4)],
      isLive: false,
    })

    expect(text()).toContain("Complete all steps to open your study for participants.")
    expect(stepItem("Codebook")?.getAttribute("title")).toBe("Complete this step first")
  })

  it("shows no warning once setup is complete", async () => {
    await render({ study: studyWithFlags({}), issues: [], isLive: true })

    expect(text()).not.toContain("needs attention")
    expect(container.querySelector("[data-testid=continue]")).toBeNull()
  })

  it("does not offer links when the study cannot be edited", async () => {
    await render({
      study: studyWithFlags({ step5Completed: false }),
      issues: [issue("codebook.not_reviewed", 5)],
      isLive: true,
      canEditStudySetup: false,
    })

    expect(container.querySelectorAll("ul a")).toHaveLength(0)
    expect(text()).toContain("Step 5")
  })
})
