import { extname } from "node:path";
import { analyzeSourceText, type AnalyzerHint } from "@shape/shp-checker";
import { loadBaseModel, type BaseModelFlags } from "../../base-model";
import { runShapeFileCheck } from "../../check-runner";
import type { CliContext } from "../../context";
import { CliDiagnosticError, EXIT_FAILURE } from "../../errors";
import { resolveFreshnessDate } from "../../freshness";
import { repositoryFiles } from "../../git";
import { stderr } from "../../io";
import { defaultShapeFiles, readChangedFiles, readCliTextFile } from "../../shape-files";

export type CheckFlags = BaseModelFlags & {
  readonly allowUnknownEffects?: boolean;
  readonly changedFiles?: string;
  readonly checkLoosening?: boolean;
  readonly checkCitedPaths?: boolean;
  readonly checkSourceEffects?: boolean;
  readonly asOf?: string;
  readonly strictFreshness?: boolean;
};

/** The source files the analyzer reads; it scans `.sql` as SQL and the rest as TypeScript. */
const ANALYZED_EXTENSIONS = new Set([
  ".cjs",
  ".cts",
  ".js",
  ".jsx",
  ".mjs",
  ".mts",
  ".sql",
  ".ts",
  ".tsx"
]);

export default async function check(
  this: CliContext,
  flags: CheckFlags,
  ...providedFiles: string[]
): Promise<void> {
  if (flags.checkLoosening && flags.baseRef === undefined && flags.baseModel === undefined) {
    throw new CliDiagnosticError("error: --check-loosening needs --base-ref or --base-model\n");
  }
  if (flags.checkSourceEffects && flags.changedFiles === undefined) {
    throw new CliDiagnosticError("error: --check-source-effects needs --changed-files\n");
  }
  const comparesChange =
    flags.changedFiles !== undefined ||
    flags.baseRef !== undefined ||
    flags.baseModel !== undefined;
  // A run that finds no model checks nothing; one that compares a change must
  // not report that as a pass.
  if (providedFiles.length === 0 && (await defaultShapeFiles()).length === 0) {
    const message = `no Shape files found under shape/ in ${process.cwd()}; nothing was checked\n`;
    if (comparesChange) {
      throw new CliDiagnosticError(`error: ${message}`, EXIT_FAILURE);
    }
    stderr(this, `warning: ${message}`);
  }
  if (flags.changedFiles === undefined && comparesChange) {
    stderr(
      this,
      "note: coverage, bindings, guarded sources and source effects were not checked: no --changed-files\n"
    );
  }
  const changedFiles =
    flags.changedFiles !== undefined ? await readChangedFiles(flags.changedFiles) : undefined;
  const existingFiles = new Set<string>();
  for (const path of changedFiles ?? []) {
    if (await Bun.file(path).exists()) {
      existingFiles.add(path);
    }
  }
  const { modules: baseModules, unparsedFile } = await loadBaseModel(
    this,
    flags,
    providedFiles,
    flags.checkLoosening === true
  );
  // Without a readable base the loosening check cannot run, so a run that asked
  // for it fails rather than passing a change it never compared.
  const notChecked =
    flags.checkLoosening && unparsedFile !== undefined
      ? `error: rule loosening and decision edits were not checked: base model file ${unparsedFile} does not parse with this shp version\n`
      : undefined;
  await runShapeFileCheck(
    this,
    providedFiles,
    {
      allowUnknownEffects: flags.allowUnknownEffects,
      baseModules,
      checkLoosening: flags.checkLoosening === true && baseModules !== undefined,
      compareHeadFilesOnly: providedFiles.length > 0,
      changedFiles,
      deletedFiles: changedFiles?.filter((path) => !existingFiles.has(path)),
      enforceBindings: true,
      freshnessDate: resolveFreshnessDate(flags),
      repositoryFiles: flags.checkCitedPaths ? await repositoryFiles() : undefined,
      sourceEffectHints:
        flags.checkSourceEffects && changedFiles !== undefined
          ? await analyzeChangedSources([...existingFiles])
          : undefined
    },
    notChecked
  );
}

/**
 * Analyzer hints for every changed source file that still exists, whether the
 * model governs it or not. A deleted file has no code left to check.
 */
async function analyzeChangedSources(existingFiles: readonly string[]): Promise<AnalyzerHint[]> {
  const hints: AnalyzerHint[] = [];
  for (const path of existingFiles) {
    if (!ANALYZED_EXTENSIONS.has(extname(path).toLowerCase())) {
      continue;
    }
    hints.push(...analyzeSourceText(path, await readCliTextFile(path)));
  }
  return hints;
}
