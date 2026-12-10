import { loadBaseModel, type BaseModelFlags } from "../../base-model";
import { runShapeFileCheck } from "../../check-runner";
import type { CliContext } from "../../context";
import { CliDiagnosticError } from "../../errors";
import { resolveFreshnessDate } from "../../freshness";
import { repositoryFiles } from "../../git";
import { readChangedFiles } from "../../shape-files";

export type CheckFlags = BaseModelFlags & {
  readonly allowUnknownEffects?: boolean;
  readonly changedFiles?: string;
  readonly checkLoosening?: boolean;
  readonly checkCitedPaths?: boolean;
  readonly asOf?: string;
  readonly strictFreshness?: boolean;
};

export default async function check(
  this: CliContext,
  flags: CheckFlags,
  ...providedFiles: string[]
): Promise<void> {
  if (flags.checkLoosening && flags.baseRef === undefined && flags.baseModel === undefined) {
    throw new CliDiagnosticError("error: --check-loosening needs --base-ref or --base-model\n");
  }
  const changedFiles =
    flags.changedFiles !== undefined ? await readChangedFiles(flags.changedFiles) : undefined;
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
      enforceBindings: true,
      freshnessDate: resolveFreshnessDate(flags),
      repositoryFiles: flags.checkCitedPaths ? await repositoryFiles() : undefined
    },
    notChecked
  );
}
