import { listDecisionsForPathsShapeModules } from "@shape/shp-checker";
import type { CliContext } from "../../context";
import { CliDiagnosticError, EXIT_FAILURE } from "../../errors";
import { stdout } from "../../io";
import { defaultShapeFiles, parseModules, readChangedFiles } from "../../shape-files";

export type DecisionsFlags = {
  readonly changedFiles?: string;
};

export default async function decisions(
  this: CliContext,
  flags: DecisionsFlags,
  ...paths: string[]
): Promise<void> {
  if (paths.length === 0 && flags.changedFiles === undefined) {
    throw new CliDiagnosticError("error: decisions needs at least one path or --changed-files\n");
  }
  const changedFiles =
    flags.changedFiles === undefined ? [] : await readChangedFiles(flags.changedFiles);
  const shapeFiles = await defaultShapeFiles();
  // An empty answer must not read as "no decision applies" when no model was read.
  if (shapeFiles.length === 0) {
    throw new CliDiagnosticError(
      `error: no Shape files found under shape/ in ${process.cwd()}; no decisions were read\n`,
      EXIT_FAILURE
    );
  }
  const modules = await parseModules(shapeFiles);
  stdout(this, listDecisionsForPathsShapeModules(modules, [...paths, ...changedFiles]));
}
