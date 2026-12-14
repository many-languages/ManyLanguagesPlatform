import { readdirSync, readFileSync } from "fs"
import { join, relative } from "path"
import ts from "typescript"
import { describe, expect, it } from "vitest"

/**
 * Steps 4, 5 and 6 are the flags other code trusts to decide who may join, download or see
 * feedback. They only stay correct if nothing else writes them, so this test fails when a new
 * writer appears. Selecting a flag (`select: { step5Completed: true }`) is fine; only writes in
 * `data` / `update` / `create` of a query, or direct assignments, count.
 */

const SRC = join(process.cwd(), "src")
const FLAG = /^step([456])Completed$/
const WRITE_CONTAINERS = new Set(["data", "update", "create"])

/** The only places allowed to write each flag. */
const ALLOWED: Record<string, string[]> = {
  step4Completed: ["src/features/studies/server/studyExtractionWrites.ts"],
  step5Completed: ["src/features/studies/server/setupEvaluation.ts"],
  step6Completed: ["src/features/studies/server/setupEvaluation.ts"],
}

function* sourceFiles(dir: string): Generator<string> {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === "node_modules" || entry.name === ".next") continue
      yield* sourceFiles(full)
    } else if (/\.(ts|tsx)$/.test(entry.name) && !/\.(test|fixtures)\.tsx?$/.test(entry.name)) {
      yield full
    }
  }
}

function propertyName(node: ts.PropertyName | ts.Expression): string | null {
  if (ts.isIdentifier(node) || ts.isStringLiteral(node)) return node.text
  return null
}

type Write = { flag: string; file: string; line: number }

function findFlagWrites(): Write[] {
  const writes: Write[] = []

  for (const path of sourceFiles(SRC)) {
    const text = readFileSync(path, "utf8")
    if (!text.includes("Completed")) continue
    const file = relative(process.cwd(), path).split("\\").join("/")
    const source = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true)

    const record = (flag: string, node: ts.Node) => {
      const { line } = source.getLineAndCharacterOfPosition(node.getStart())
      writes.push({ flag, file, line: line + 1 })
    }

    const visit = (node: ts.Node) => {
      // `{ data: { step5Completed: ... } }`, also for `update` and `create` of an upsert.
      if (ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) {
        const name = propertyName(node.name)
        const container = node.parent
        const owner = ts.isObjectLiteralExpression(container) ? container.parent : undefined
        if (
          name &&
          FLAG.test(name) &&
          owner &&
          ts.isPropertyAssignment(owner) &&
          WRITE_CONTAINERS.has(propertyName(owner.name) ?? "")
        ) {
          record(name, node)
        }
      }
      // `updateData.step5Completed = value`
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
        ts.isPropertyAccessExpression(node.left) &&
        FLAG.test(node.left.name.text)
      ) {
        record(node.left.name.text, node)
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
  }
  return writes
}

describe("writers of the derived setup flags", () => {
  const writes = findFlagWrites()

  it("finds the writers that are expected to exist, so the scan cannot silently go blind", () => {
    const found = new Set(writes.map((write) => `${write.flag} ${write.file}`))
    expect(found).toContain("step4Completed src/features/studies/server/studyExtractionWrites.ts")
    expect(found).toContain("step5Completed src/features/studies/server/setupEvaluation.ts")
    expect(found).toContain("step6Completed src/features/studies/server/setupEvaluation.ts")
  })

  it("has no writer of step 4, 5 or 6 outside the places that own them", () => {
    const unexpected = writes.filter((write) => !ALLOWED[write.flag]?.includes(write.file))
    expect(
      unexpected.map((write) => `${write.flag} written at ${write.file}:${write.line}`)
    ).toEqual([])
  })
})
