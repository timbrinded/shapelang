import { Glob } from "bun";
import { stat } from "node:fs/promises";
import {
  formatDiagnostics,
  parseShapeModule,
  type CheckModuleInput,
  type ParseDiagnostic,
  type ShapeModule
} from "@shape/shp-checker";
import { CliDiagnosticError, EXIT_USAGE, errorMessage } from "./errors";

export type LoadedShapeModule = { module: ShapeModule; filePath: string };

export type LoadedShapeModulesResult = {
  modules: LoadedShapeModule[];
  diagnostics: ParseDiagnostic[];
};

export async function defaultShapeFiles(): Promise<string[]> {
  const patterns = ["shape/**/*.shape"];
  const files = new Set<string>();
  for (const pattern of patterns) {
    const glob = new Glob(pattern);
    for await (const file of glob.scan({ cwd: process.cwd(), onlyFiles: true })) {
      files.add(file);
    }
  }
  return [...files].sort();
}

export async function readChangedFiles(path: string): Promise<string[]> {
  const text = await readCliTextFile(path);
  return text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .map(unquoteGitPath);
}

const GIT_PATH_ESCAPES: Readonly<Record<string, number>> = {
  a: 0x07,
  b: 0x08,
  f: 0x0c,
  n: 0x0a,
  r: 0x0d,
  t: 0x09,
  v: 0x0b,
  '"': 0x22,
  "\\": 0x5c
};

/**
 * A path as git writes it with `core.quotePath` on, its default: a name with a
 * non-ASCII byte, a quote, a backslash, or a control character is wrapped in
 * double quotes, with C-style escapes and each non-ASCII byte as `\ooo` octal.
 * Any other line is returned unchanged.
 */
export function unquoteGitPath(line: string): string {
  if (line.length < 2 || !line.startsWith('"') || !line.endsWith('"')) {
    return line;
  }
  const bytes: number[] = [];
  const encoder = new TextEncoder();
  const body = line.slice(1, -1);
  for (let index = 0; index < body.length; index += 1) {
    const char = body[index] ?? "";
    if (char !== "\\") {
      bytes.push(...encoder.encode(char));
      continue;
    }
    const octal = /^[0-3][0-7]{2}/.exec(body.slice(index + 1, index + 4))?.[0];
    const escaped = GIT_PATH_ESCAPES[body[index + 1] ?? ""];
    if (octal !== undefined) {
      bytes.push(Number.parseInt(octal, 8));
      index += 3;
    } else if (escaped !== undefined) {
      bytes.push(escaped);
      index += 1;
    } else {
      return line;
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}

export async function providedOrDefaultShapeFiles(
  providedFiles: readonly string[]
): Promise<string[]> {
  return providedFiles.length > 0 ? [...providedFiles] : await defaultShapeFiles();
}

export async function loadShapeModules(
  paths: readonly string[]
): Promise<LoadedShapeModulesResult> {
  const modules: LoadedShapeModule[] = [];
  const diagnostics: ParseDiagnostic[] = [];
  for (const filePath of paths) {
    try {
      const parsed = parseShapeModule(await Bun.file(filePath).text(), filePath);
      if (parsed.ok) {
        modules.push({ module: parsed.module, filePath });
      } else {
        diagnostics.push(...parsed.diagnostics);
      }
    } catch (error) {
      diagnostics.push({
        kind: "parse",
        filePath,
        message: errorMessage(error)
      });
    }
  }
  return { modules, diagnostics };
}

export async function parseModules(paths: readonly string[]): Promise<LoadedShapeModule[]> {
  const result = await loadShapeModules(paths);
  if (result.diagnostics.length > 0) {
    throw new CliDiagnosticError(
      formatDiagnostics({ ok: false, exitCode: EXIT_USAGE, diagnostics: result.diagnostics }),
      EXIT_USAGE
    );
  }
  return result.modules;
}

export async function parseProvidedOrDefaultModules(
  providedFiles: readonly string[]
): Promise<CheckModuleInput[]> {
  return parseModules(await providedOrDefaultShapeFiles(providedFiles));
}

export async function readCliTextFile(path: string): Promise<string> {
  try {
    return await Bun.file(path).text();
  } catch (error) {
    throw new CliDiagnosticError(`error: failed to read ${path}\n\n${errorMessage(error)}\n`);
  }
}

/** True when `path` names an existing directory; false when it is missing or a file. */
export async function isDirectory(path: string): Promise<boolean> {
  try {
    return (await stat(path)).isDirectory();
  } catch {
    return false;
  }
}
