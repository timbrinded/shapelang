import {
  checkShapeFiles,
  formatDiagnostics,
  type CheckOptions,
  type CheckResult
} from "@shape/shp-checker";
import type { CliContext } from "./context";
import { setExitCode, stderr, stdout } from "./io";
import { providedOrDefaultShapeFiles } from "./shape-files";

/**
 * Runs `shp check` on the provided or default files and prints the result.
 * `notChecked`, when given, is an error saying a requested check could not run:
 * it is printed after the result, replaces a pass line, and fails the run.
 */
export async function runShapeFileCheck(
  context: CliContext,
  providedFiles: readonly string[],
  options: CheckOptions,
  notChecked?: string
): Promise<CheckResult> {
  const files = await providedOrDefaultShapeFiles(providedFiles);
  const result = await checkShapeFiles(files, options);
  if (notChecked !== undefined) {
    // Diagnostics and warnings print as usual, without the pass line.
    const output =
      result.diagnostics.length === 0 ? "" : `${formatDiagnostics({ ...result, ok: false })}\n`;
    stderr(context, `${output}${notChecked}`);
    setExitCode(context, result.exitCode === 0 ? 1 : result.exitCode);
    return result;
  }
  const output = formatDiagnostics(result);
  if (result.exitCode === 0) {
    stdout(context, output);
  } else {
    stderr(context, output);
  }
  setExitCode(context, result.exitCode);
  return result;
}
