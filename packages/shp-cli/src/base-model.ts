import { Glob } from "bun";
import { join, relative, resolve } from "node:path";
import { parseShapeModule, type CheckModuleInput } from "@shape/shp-checker";
import type { CliContext } from "./context";
import { CliDiagnosticError } from "./errors";
import { git, readBlobs } from "./git";
import { stderr } from "./io";
import { readCliTextFile } from "./shape-files";

export type BaseModelFlags = {
  readonly baseRef?: string;
  readonly baseModel?: string;
};

// Generated AST modules never declare attestations, so the base model skips
// them unless decision edits are compared, where authored rules and memories
// that name a generated declaration must resolve the same way on both sides.
const GENERATED_AST_PREFIX = "shape/generated/ast/";

/**
 * Loads the `.shape` files the check compares attestations against: those under
 * `shape/` plus the files named on the command line, at their repository paths.
 * Reading all of `shape/` even for a narrower check still finds an attestation
 * that moved out of a file the current check does not name. `--base-ref` reads
 * the files from git at the merge base of REF and HEAD; `--base-model` reads
 * them from a directory that mirrors the repository. Returns undefined when
 * neither is given, or when a base file cannot be parsed, in which case
 * attestations fall back to the declaring-file rule.
 */
export async function loadBaseModules(
  context: CliContext,
  flags: BaseModelFlags,
  providedFiles: readonly string[]
): Promise<CheckModuleInput[] | undefined> {
  return (await loadBaseModel(context, flags, providedFiles)).modules;
}

export type LoadedBaseModel = {
  /** Undefined when no base was requested or a base file did not parse. */
  modules?: CheckModuleInput[];
  /** The first base file that did not parse, at its repository path. */
  unparsedFile?: string;
  /** Use this same commit to compute the working-tree diff for --since. */
  mergeBase?: string;
};

/**
 * {@link loadBaseModules}, also naming the base file that did not parse. With
 * `includeGeneratedAst`, the generated AST modules under `shape/` are loaded
 * too, as generated modules.
 */
export async function loadBaseModel(
  context: CliContext,
  flags: BaseModelFlags,
  providedFiles: readonly string[],
  includeGeneratedAst = false
): Promise<LoadedBaseModel> {
  if (flags.baseRef !== undefined && flags.baseModel !== undefined) {
    throw new CliDiagnosticError("error: --base-ref and --base-model cannot be combined\n");
  }
  const selection = [
    "shape",
    ...providedFiles.map((file) => relative(process.cwd(), resolve(file)).replace(/\\/g, "/"))
  ];
  const selected = (path: string): boolean =>
    path.endsWith(".shape") &&
    (includeGeneratedAst || !path.startsWith(GENERATED_AST_PREFIX)) &&
    selection.some((entry) => path === entry || path.startsWith(`${entry}/`));

  let sources: { filePath: string; text: string }[];
  let mergeBase: string | undefined;
  if (flags.baseRef !== undefined) {
    mergeBase = (
      await git(["merge-base", "--", flags.baseRef, "HEAD"], `resolve --base-ref ${flags.baseRef}`)
    ).trim();
    sources = await readBaseRefSources(mergeBase, selected);
  } else if (flags.baseModel !== undefined) {
    sources = await readBaseModelSources(flags.baseModel, selected);
    // An empty base would count every attestation as new without a word.
    if (sources.length === 0) {
      throw new CliDiagnosticError(
        `error: --base-model ${flags.baseModel} holds no .shape files at their repository paths, such as shape/\n`
      );
    }
  } else {
    return {};
  }

  const modules: CheckModuleInput[] = [];
  for (const source of sources) {
    const parsed = parseShapeModule(source.text, source.filePath);
    if (!parsed.ok) {
      stderr(
        context,
        `warning: could not parse base model file ${source.filePath}; attestations count when their .shape file changed\n`
      );
      return { unparsedFile: source.filePath, mergeBase };
    }
    modules.push({
      module: parsed.module,
      filePath: source.filePath,
      origin: source.filePath.startsWith(GENERATED_AST_PREFIX) ? "generated_ast" : "authored"
    });
  }
  return { modules, mergeBase };
}

async function readBaseRefSources(
  commit: string,
  selected: (path: string) => boolean
): Promise<{ filePath: string; text: string }[]> {
  const listing = await git(["ls-tree", "-r", "-z", commit], `list .shape files at ${commit}`);
  const files = listing.split("\0").flatMap((record) => {
    const separator = record.indexOf("\t");
    const filePath = record.slice(separator + 1);
    if (!selected(filePath)) return [];
    const [, type, oid] = record.slice(0, separator).split(" ");
    if (type !== "blob" || !oid) {
      throw new CliDiagnosticError(`error: expected a file at ${commit}:${filePath}\n`);
    }
    return [{ filePath, oid }];
  });
  files.sort((a, b) => (a.filePath < b.filePath ? -1 : a.filePath > b.filePath ? 1 : 0));
  return readBlobs(files);
}

async function readBaseModelSources(
  directory: string,
  selected: (path: string) => boolean
): Promise<{ filePath: string; text: string }[]> {
  const paths: string[] = [];
  for await (const path of new Glob("**/*.shape").scan({ cwd: directory, onlyFiles: true })) {
    const repositoryPath = path.replace(/\\/g, "/");
    if (selected(repositoryPath)) {
      paths.push(repositoryPath);
    }
  }
  return Promise.all(
    paths.sort().map(async (path) => ({
      filePath: path,
      text: await readCliTextFile(join(directory, path))
    }))
  );
}
