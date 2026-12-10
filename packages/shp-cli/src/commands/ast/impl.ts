import {
  compareCodepointStrings,
  generateShapeFromAstJson,
  generateShapeFromSourceFiles,
  isGeneratedAstManifest,
  isGeneratedAstModuleName,
  normalizeGeneratedModuleName,
  normalizeGeneratedAstPath,
  parseShapeModule,
  type AstGenerationDiagnostic,
  type AstSourceFileInput,
  type GeneratedAstManifestEntry,
  type GenerateShapeOptions,
  type SourceLanguageName
} from "@shape/shp-checker";
import { Glob } from "bun";
import { createHash } from "node:crypto";
import { mkdir, readFile, rm, stat } from "node:fs/promises";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import type { CliContext } from "../../context";
import { CliDiagnosticError, EXIT_FAILURE, EXIT_USAGE, errorMessage } from "../../errors";
import { stderr, stdout } from "../../io";
import { readCliTextFile } from "../../shape-files";

type AstOutputFlags = {
  readonly module?: string;
  readonly includeAstLayer?: boolean;
  readonly rawOut?: string;
};

export type AstSourceFlags = AstOutputFlags & {
  readonly language?: SourceLanguageName;
  readonly allowParseErrors?: boolean;
  readonly outDir?: string;
  readonly check?: boolean;
};

export type AstJsonFlags = AstOutputFlags;

export async function astSource(
  this: CliContext,
  flags: AstSourceFlags,
  ...sourcePaths: string[]
): Promise<void> {
  if (flags.outDir) {
    await writeGeneratedAstDirectory.call(this, flags, sourcePaths);
    return;
  }
  if (flags.check) {
    throw new CliDiagnosticError("error: --check requires --out-dir\n", EXIT_USAGE);
  }

  const outputOptions = shapeOptions(flags);
  const files: AstSourceFileInput[] = [];
  for (const path of sourcePaths) {
    files.push({
      path,
      source: await readCliTextFile(path),
      language: flags.language
    });
  }

  const result = await generateShapeFromSourceFiles(files, {
    ...outputOptions,
    allowParseErrors: flags.allowParseErrors
  });
  if (!result.ok) {
    throw new CliDiagnosticError(
      formatAstDiagnostics(result.diagnostics),
      diagnosticsExitCode(result.diagnostics)
    );
  }

  emitAstWarnings.call(this, result.diagnostics);
  await writeOutput.call(this, flags, result.value.semanticShape, result.value.rawShape);
}

async function writeGeneratedAstDirectory(
  this: CliContext,
  flags: AstSourceFlags,
  sourcePaths: string[]
): Promise<void> {
  if (flags.rawOut) {
    throw new CliDiagnosticError(
      "error: --out-dir and --raw-out cannot be used together\n",
      EXIT_USAGE
    );
  }
  if (flags.includeAstLayer) {
    throw new CliDiagnosticError(
      "error: --out-dir writes semantic AST drafts only; use --raw-out without --out-dir for raw traces\n",
      EXIT_USAGE
    );
  }

  const outDir = flags.outDir ?? "";
  const moduleBase = flags.module ?? "shape.generated.ast";
  if (!isGeneratedAstModuleName(moduleBase)) {
    throw new CliDiagnosticError(
      "error: --out-dir module base must be shape.generated.ast or a child module\n",
      EXIT_USAGE
    );
  }
  const manifestEntries: GeneratedAstManifestEntry[] = [];
  const writes: { path: string; contents: string }[] = [];
  const outputPaths = new Map<string, string>();
  const moduleNames = new Map<string, string>();
  const workspaceRoot = await discoverWorkspaceRoot();
  const sourceEntries = sourcePaths
    .map((sourcePath) => ({
      sourcePath,
      relativeSourcePath: generatedRelativeSourcePath(sourcePath, workspaceRoot)
    }))
    .sort((left, right) =>
      compareCodepointStrings(left.relativeSourcePath, right.relativeSourcePath)
    );

  for (const { sourcePath, relativeSourcePath } of sourceEntries) {
    const file = {
      path: relativeSourcePath,
      source: await readCliTextFile(sourcePath),
      language: flags.language
    };
    const moduleName = disambiguateGeneratedModule(
      moduleNames,
      normalizeGeneratedModuleName(`${moduleBase}.${sourcePathToModuleSuffix(relativeSourcePath)}`),
      relativeSourcePath
    );
    const result = await generateShapeFromSourceFiles([file], {
      moduleName,
      allowParseErrors: flags.allowParseErrors
    });
    if (!result.ok) {
      throw new CliDiagnosticError(
        formatAstDiagnostics(result.diagnostics),
        diagnosticsExitCode(result.diagnostics)
      );
    }
    emitAstWarnings.call(this, result.diagnostics);
    const outputPath = join(outDir, `${relativeSourcePath.replace(/\.[^/.]+$/, "")}.shape`);
    ensureUniqueGeneratedValue(outputPaths, outputPath, relativeSourcePath, "output path");
    writes.push({ path: outputPath, contents: result.value.semanticShape });
    manifestEntries.push({
      module: moduleName,
      path: normalizeGeneratedAstPath(outputPath, workspaceRoot),
      sources: [relativeSourcePath]
    });
  }

  const manifestPath = join(outDir, "manifest.json");
  writes.push({
    path: manifestPath,
    contents: `${JSON.stringify({ version: 1, generatedAt: "deterministic", entries: manifestEntries }, null, 2)}\n`
  });

  if (flags.check) {
    const stale = [
      ...(await changedGeneratedFiles(writes)),
      ...(await extraGeneratedFiles(outDir, writes, workspaceRoot))
    ].sort(compareCodepointStrings);
    if (stale.length > 0) {
      throw new CliDiagnosticError(
        `error: generated AST Shape files are stale\n\n${stale.map((path) => `  ${path}`).join("\n")}\n`,
        EXIT_FAILURE
      );
    }
    stdout(this, `Generated AST Shape files are up to date in ${outDir}.\n`);
    return;
  }

  for (const extraPath of await extraGeneratedFiles(outDir, writes, workspaceRoot)) {
    await rm(extraPath, { force: true });
  }
  for (const write of writes) {
    await mkdir(dirname(write.path), { recursive: true });
    await Bun.write(write.path, write.contents);
  }
  stdout(this, `Wrote ${manifestEntries.length} generated AST Shape file(s) to ${outDir}.\n`);
}

async function discoverWorkspaceRoot(): Promise<string> {
  const child = Bun.spawn(["git", "rev-parse", "--show-toplevel"], {
    stdout: "pipe",
    stderr: "pipe"
  });
  const output = await new Response(child.stdout).text();
  const exitCode = await child.exited;
  if (exitCode !== 0) {
    return process.cwd();
  }
  const root = output.trim();
  return root ? resolve(root) : process.cwd();
}

function generatedRelativeSourcePath(sourcePath: string, workspaceRoot: string): string {
  const relativePath = relative(workspaceRoot, resolve(sourcePath));
  const normalized = relativePath.replace(/\\/g, "/").replace(/^\.\//, "");
  if (normalized === ".." || normalized.startsWith("../")) {
    throw new CliDiagnosticError(
      `error: --out-dir source path must be inside the current workspace: ${sourcePath}\n`,
      EXIT_USAGE
    );
  }
  return normalized;
}

function sourcePathToModuleSuffix(sourcePath: string): string {
  return sourcePath
    .replace(/\.[^/.]+$/, "")
    .split(/[\\/]+/)
    .filter((part) => part.length > 0)
    .map((part) => part.replace(/[^A-Za-z0-9_]/g, "_"))
    .map((part) => (/^[A-Za-z_]/.test(part) ? part : `_${part}`))
    .join(".");
}

function ensureUniqueGeneratedValue(
  seen: Map<string, string>,
  value: string,
  sourcePath: string,
  label: string
): void {
  const existingSource = seen.get(value);
  if (existingSource) {
    throw new CliDiagnosticError(
      `error: generated AST ${label} collision\n\n  ${existingSource}\n  ${sourcePath}\n\nChoose distinct source paths or an explicit module base.\n`,
      EXIT_USAGE
    );
  }
  seen.set(value, sourcePath);
}

// Distinct source paths can normalize to the same module name (e.g. Python
// `__init__.py` vs `init.py` both collapse to `…init`). Rather than abort the
// whole batch, append a short, deterministic hash of the source path to keep
// module names unique. Output-path collisions (two files → one .shape) remain a
// hard error since they cannot be disambiguated.
function disambiguateGeneratedModule(
  seen: Map<string, string>,
  moduleName: string,
  sourcePath: string
): string {
  if (!seen.has(moduleName)) {
    seen.set(moduleName, sourcePath);
    return moduleName;
  }
  let attempt = 0;
  let candidate = moduleName;
  do {
    const hash = createHash("sha256")
      .update(attempt === 0 ? sourcePath : `${sourcePath}#${attempt}`)
      .digest("hex")
      .slice(0, 8);
    candidate = `${moduleName}_g${hash}`;
    attempt += 1;
  } while (seen.has(candidate));
  seen.set(candidate, sourcePath);
  return candidate;
}

async function changedGeneratedFiles(
  writes: { path: string; contents: string }[]
): Promise<string[]> {
  const changed: string[] = [];
  for (const write of writes) {
    try {
      const existing = await readFile(write.path, "utf8");
      if (existing !== write.contents) {
        changed.push(write.path);
      }
    } catch {
      changed.push(write.path);
    }
  }
  return changed;
}

async function extraGeneratedFiles(
  outDir: string,
  writes: { path: string; contents: string }[],
  workspaceRoot: string
): Promise<string[]> {
  const expected = new Set(writes.map((write) => resolve(write.path)));
  const existing = await existingGeneratedFiles(outDir, workspaceRoot);
  return existing.filter((path) => !expected.has(resolve(path)));
}

/**
 * The files under the output directory that the generator owns: the manifest,
 * every file it lists, and every other `.shape` file that declares a generated
 * AST module. The last group catches a hand-added file in the generator's
 * namespace. Files with other module names are left alone; under
 * shape/generated/ast the checker still loads them as generated.
 */
async function existingGeneratedFiles(dir: string, workspaceRoot: string): Promise<string[]> {
  const listed = await manifestGeneratedFiles(dir, workspaceRoot);
  const unlisted = await generatedModuleFiles(dir, new Set(listed.map((path) => resolve(path))));
  return [...listed, ...unlisted].sort(compareCodepointStrings);
}

async function manifestGeneratedFiles(dir: string, workspaceRoot: string): Promise<string[]> {
  const manifestPath = join(dir, "manifest.json");
  try {
    const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as unknown;
    if (!isGeneratedAstManifest(manifest)) {
      return [];
    }
    const files = [manifestPath];
    for (const entry of manifest.entries) {
      const path = manifestEntryOutputPath(dir, entry.path, workspaceRoot);
      if (path) {
        files.push(path);
      }
    }
    return files;
  } catch {
    return [];
  }
}

/**
 * Unlisted `.shape` files under DIR that declare a generated AST module. A
 * missing DIR has none. A file that cannot be read fails the command, so one
 * unreadable file cannot hide the others.
 */
async function generatedModuleFiles(dir: string, listed: ReadonlySet<string>): Promise<string[]> {
  if (!(await isDirectory(dir))) {
    return [];
  }
  const files: string[] = [];
  for await (const relativePath of new Glob("**/*.shape").scan({ cwd: dir, onlyFiles: true })) {
    const path = resolve(dir, relativePath);
    if (listed.has(path)) {
      continue;
    }
    let source: string;
    try {
      source = await readFile(path, "utf8");
    } catch (error) {
      throw new CliDiagnosticError(
        `error: cannot read ${path} in the generated AST directory\n\n${errorMessage(error)}\n`,
        EXIT_FAILURE
      );
    }
    const parsed = parseShapeModule(source, path);
    if (parsed.ok && isGeneratedAstModuleName(parsed.module.name ?? "")) {
      files.push(path);
    }
  }
  return files;
}

async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}

function manifestEntryOutputPath(
  outDir: string,
  manifestPath: string,
  workspaceRoot: string
): string | undefined {
  const absoluteOutDir = resolve(outDir);
  const absolutePath = isAbsolute(manifestPath)
    ? resolve(manifestPath)
    : resolve(workspaceRoot, manifestPath);
  const relativePath = relative(absoluteOutDir, absolutePath);
  if (relativePath === "" || (!relativePath.startsWith("..") && !isAbsolute(relativePath))) {
    return absolutePath;
  }
  return undefined;
}

export async function astJson(
  this: CliContext,
  flags: AstJsonFlags,
  ...jsonPaths: string[]
): Promise<void> {
  const outputOptions = shapeOptions(flags);
  if (jsonPaths.length !== 1) {
    throw new CliDiagnosticError("error: `shp ast json` expects exactly one AST JSON file\n");
  }

  let astJsonValue: unknown;
  const [jsonPath] = jsonPaths;
  try {
    astJsonValue = JSON.parse(await readCliTextFile(jsonPath ?? ""));
  } catch (error) {
    throw new CliDiagnosticError(`error: failed to parse ${jsonPath}\n\n${errorMessage(error)}\n`);
  }

  const result = generateShapeFromAstJson(astJsonValue, outputOptions);
  if (!result.ok) {
    throw new CliDiagnosticError(
      formatAstDiagnostics(result.diagnostics),
      diagnosticsExitCode(result.diagnostics)
    );
  }

  emitAstWarnings.call(this, result.diagnostics);
  await writeOutput.call(this, flags, result.value.semanticShape, result.value.rawShape);
}

function shapeOptions(flags: AstOutputFlags): GenerateShapeOptions {
  if (flags.includeAstLayer && flags.rawOut) {
    throw new CliDiagnosticError(
      "error: --include-ast-layer and --raw-out cannot be used together\n",
      EXIT_USAGE
    );
  }

  return {
    moduleName: flags.module,
    includeAstLayer: flags.includeAstLayer === true,
    rawModuleName: flags.rawOut ? `${flags.module ?? "generated.ast"}.raw` : undefined
  };
}

async function writeOutput(
  this: CliContext,
  flags: AstOutputFlags,
  semanticShape: string,
  rawShape: string | undefined
): Promise<void> {
  if (flags.rawOut) {
    if (!rawShape) {
      throw new CliDiagnosticError(
        "error: --raw-out requested but raw AST output was not generated\n",
        EXIT_USAGE
      );
    }
    await Bun.write(flags.rawOut, rawShape);
  }
  stdout(this, semanticShape);
}

function formatAstDiagnostics(diagnostics: AstGenerationDiagnostic[]): string {
  const lines = diagnostics.map((diagnostic) => {
    const location = diagnostic.path
      ? `${diagnostic.path}${diagnostic.nodeId ? `:${diagnostic.nodeId}` : ""}: `
      : "";
    return `${diagnostic.kind} ${diagnostic.code}: ${location}${diagnostic.message}`;
  });
  return `error: AST generation failed\n\n${lines.join("\n")}\n`;
}

function emitAstWarnings(this: CliContext, diagnostics: AstGenerationDiagnostic[]): void {
  const warnings = diagnostics.filter((diagnostic) => diagnostic.kind === "warning");
  if (warnings.length === 0) {
    return;
  }
  stderr(this, `${warnings.map(formatAstDiagnosticLine).join("\n")}\n`);
}

function formatAstDiagnosticLine(diagnostic: AstGenerationDiagnostic): string {
  const location = diagnostic.path
    ? `${diagnostic.path}${diagnostic.nodeId ? `:${diagnostic.nodeId}` : ""}: `
    : "";
  return `${diagnostic.kind} ${diagnostic.code}: ${location}${diagnostic.message}`;
}

function diagnosticsExitCode(diagnostics: AstGenerationDiagnostic[]): number {
  return diagnostics.some(
    (diagnostic) => diagnostic.code === "parse_error" || diagnostic.code === "parse_failed"
  )
    ? EXIT_FAILURE
    : EXIT_USAGE;
}
