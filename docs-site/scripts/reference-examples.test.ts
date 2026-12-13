// Check the promises made by these pages separately from the site-wide parser test.
// Examples elsewhere can be fragments of a larger model or intentionally fail.
import { expect, test } from "bun:test";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { formatDiagnostics, formatShapeSource, IncrementalShapeChecker } from "@shape/shp-checker";
import { extractShapeFences } from "./verify-shape-blocks.ts";

async function referenceExamples(page: string) {
  const path = join(import.meta.dir, "../src/content/docs/reference", page);
  return extractShapeFences(await readFile(path, "utf8"));
}

test("[locked-intended] standalone examples pass in canonical form — anchor: docs-site/src/content/docs/reference/language-syntax.md", async () => {
  const examples = (await referenceExamples("language-syntax.md")).filter(
    ({ info }) => info === "shape"
  );
  expect(examples.length).toBeGreaterThan(0);
  for (const { code: source, line } of examples) {
    const filePath = source.startsWith("module shape.generated.ast.")
      ? "shape/generated/ast/example.shape"
      : "shape/example.shape";
    const { result } = new IncrementalShapeChecker().check([{ filePath, source }]);
    const location = `language-syntax.md:${line}`;
    expect(result.diagnostics, location).toEqual([]);
    expect(formatShapeSource(source, filePath), location).toEqual({ ok: true, formatted: source });
  }
});

test("[locked-intended] the worked error quotes the checker output — anchor: docs-site/src/content/docs/reference/diagnostics.md", async () => {
  const examples = await referenceExamples("diagnostics.md");
  const source = examples.find(({ info }) => info === "shape")?.code;
  const excerpt = examples.find(({ info }) => info === "text")?.code;
  if (!source || !excerpt)
    throw new Error("Expected the model and diagnostic in Reading a diagnostic");
  const { result } = new IncrementalShapeChecker().check([{ filePath: "history.shape", source }]);
  expect(result.exitCode).toBe(1);
  expect(formatDiagnostics(result)).toContain(excerpt);
});
