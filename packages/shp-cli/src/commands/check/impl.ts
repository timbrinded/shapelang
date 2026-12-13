import { realpath } from "node:fs/promises";
import { extname, isAbsolute, relative, sep } from "node:path";
import {
  analyzeSourceBindings,
  analyzeSourceText,
  type AnalyzerHint,
  type SourceRelationHint
} from "@shape/shp-checker";
import { loadBaseModel, type BaseModelFlags } from "../../base-model";
import { runShapeFileCheck } from "../../check-runner";
import type { CliContext } from "../../context";
import { CliDiagnosticError, EXIT_FAILURE } from "../../errors";
import { resolveFreshnessDate } from "../../freshness";
import { changedFilesSince, git, repositoryFiles } from "../../git";
import { stderr } from "../../io";
import { defaultShapeFiles, readChangedFiles, readCliTextFile } from "../../shape-files";

export type CheckFlags = BaseModelFlags & {
  readonly allowUnknownEffects?: boolean;
  readonly changedFiles?: string;
  readonly since?: string;
  readonly checkSourceRelations?: boolean;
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
  if (flags.since !== undefined) {
    if (
      flags.since.trim() === "" ||
      flags.baseRef !== undefined ||
      flags.baseModel !== undefined ||
      flags.changedFiles !== undefined ||
      providedFiles.length > 0 ||
      flags.allowUnknownEffects ||
      flags.checkLoosening === false ||
      flags.checkCitedPaths === false ||
      flags.checkSourceEffects === false ||
      flags.checkSourceRelations === false
    ) {
      throw new CliDiagnosticError(
        "error: --since needs a Git ref and checks the whole change. Omit other base, file selection, draft and opt-out flags.\n"
      );
    }
    if ((await git(["rev-parse", "--show-prefix"], "locate Git root")) !== "\n") {
      throw new CliDiagnosticError(
        "error: run --since from the root of the Git repository to check the whole change.\n"
      );
    }
    flags = {
      ...flags,
      baseRef: flags.since,
      checkLoosening: true,
      checkCitedPaths: true,
      checkSourceEffects: true,
      checkSourceRelations: true
    };
  }
  if (flags.checkLoosening && flags.baseRef === undefined && flags.baseModel === undefined) {
    throw new CliDiagnosticError("error: --check-loosening needs --base-ref or --base-model\n");
  }
  if (flags.checkSourceRelations && flags.changedFiles === undefined && flags.since === undefined) {
    throw new CliDiagnosticError("error: --check-source-relations needs --changed-files\n");
  }
  if (flags.checkSourceEffects && flags.changedFiles === undefined && flags.since === undefined) {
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
  if (flags.changedFiles === undefined && flags.since === undefined && comparesChange) {
    stderr(
      this,
      "note: coverage, bindings, guarded sources and source effects were not checked: no --changed-files\n"
    );
  }
  const {
    modules: baseModules,
    unparsedFile,
    mergeBase
  } = await loadBaseModel(this, flags, providedFiles, flags.checkLoosening === true);
  const changedFiles =
    flags.since !== undefined && mergeBase !== undefined
      ? await changedFilesSince(mergeBase)
      : flags.changedFiles !== undefined
        ? await readChangedFiles(flags.changedFiles)
        : undefined;
  const existingFiles = new Set<string>();
  for (const path of changedFiles ?? []) {
    if (await Bun.file(path).exists()) {
      existingFiles.add(path);
    }
  }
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
      ...(flags.checkSourceEffects || flags.checkSourceRelations
        ? await analyzeChangedSources(this, existingFiles, flags)
        : {})
    },
    notChecked
  );
}

/**
 * Analyzer hints for every changed source file that still exists, whether the
 * model governs it or not. A deleted file has no code left to check.
 */
async function analyzeChangedSources(
  context: CliContext,
  existingFiles: ReadonlySet<string>,
  flags: CheckFlags
) {
  const sourceEffectHints: AnalyzerHint[] = [];
  const sourceRelationHints: SourceRelationHint[] = [];
  const root = flags.since === undefined ? undefined : await realpath(".");
  for (const path of existingFiles) {
    const extension = extname(path).toLowerCase();
    if (!ANALYZED_EXTENSIONS.has(extension) || (extension === ".sql" && !flags.checkSourceEffects))
      continue;
    if (root) {
      const resolved = relative(root, await realpath(path));
      if (resolved === ".." || resolved.startsWith(".." + sep) || isAbsolute(resolved)) {
        throw new CliDiagnosticError(
          `error: --since cannot read ${path} outside the Git repository.\n`
        );
      }
    }
    const source = await readCliTextFile(path);
    const bindings =
      flags.checkSourceRelations && extension !== ".sql"
        ? analyzeSourceBindings(path, source)
        : undefined;
    if (bindings?.syntaxErrorLine !== undefined) {
      stderr(
        context,
        `warning: ${path}:${bindings.syntaxErrorLine}: syntax error. Skipped source relations and constant resolution for this file.\n`
      );
    }
    if (bindings) sourceRelationHints.push(...bindings.relations);
    if (flags.checkSourceEffects)
      sourceEffectHints.push(...analyzeSourceText(path, source, bindings));
  }
  return {
    sourceEffectHints: flags.checkSourceEffects ? sourceEffectHints : undefined,
    sourceRelationHints: flags.checkSourceRelations ? sourceRelationHints : undefined
  };
}
