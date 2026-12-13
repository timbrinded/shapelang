import { CliDiagnosticError, EXIT_USAGE } from "./errors";

export async function git(args: string[], action: string): Promise<string> {
  return (await gitBytes(args, action)).toString("utf8");
}

async function gitBytes(args: string[], action: string, input?: string): Promise<Buffer> {
  const child = Bun.spawn(["git", ...args], {
    stdin: input === undefined ? "ignore" : new Blob([input]),
    stdout: "pipe",
    stderr: "pipe"
  });
  const [output, errorOutput, exitCode] = await Promise.all([
    new Response(child.stdout).arrayBuffer(),
    new Response(child.stderr).text(),
    child.exited
  ]);
  if (exitCode !== 0) {
    throw new CliDiagnosticError(
      `error: failed to ${action}\n\n${errorOutput.trim()}\n`,
      EXIT_USAGE
    );
  }
  return Buffer.from(output);
}

/**
 * Tracked and untracked, non-ignored files, relative to the current directory.
 * A tracked file deleted but not yet staged is left out. A file outside a sparse
 * checkout stays in, since git still tracks it; that is why deletions come from
 * git rather than from the filesystem.
 */
export async function repositoryFiles(): Promise<string[]> {
  const [listing, deletedListing] = await Promise.all([
    git(["ls-files", "-z", "--cached", "--others", "--exclude-standard"], "list repository files"),
    git(["ls-files", "-z", "--deleted"], "list deleted files")
  ]);
  const deleted = new Set(deletedListing.split("\0"));
  return [...new Set(listing.split("\0").filter((path) => path.length > 0 && !deleted.has(path)))];
}

/** Git reports the net change from the merge base to the working tree, including
 * both sides of a move. NUL framing preserves whitespace and non-ASCII names. */
export async function changedFilesSince(commit: string): Promise<string[]> {
  const [modified, added] = await Promise.all([
    git(
      ["diff", "--no-renames", "--name-only", "-z", "--relative", commit, "--", "."],
      "list changed files"
    ),
    git(["ls-files", "-z", "--others", "--exclude-standard"], "list untracked files")
  ]);
  return [...new Set((modified + added).split("\0").filter(Boolean))].sort();
}

/** Request objects by ID so filenames never enter the line-based batch protocol.
 * Sizes are bytes, not JS string lengths. Reject missing or incomplete records. */
export async function readBlobs(
  files: readonly { filePath: string; oid: string }[]
): Promise<{ filePath: string; text: string }[]> {
  if (files.length === 0) return [];
  const bytes = await gitBytes(
    ["cat-file", "--batch", "--buffer"],
    "read base Shape files",
    files.map(({ oid }) => oid + "\n").join("")
  );
  let offset = 0;
  return files.map(({ filePath, oid }) => {
    const headerEnd = bytes.indexOf(10, offset);
    const [id, type, size] = bytes.toString("ascii", offset, headerEnd).split(" ");
    const length = Number(size);
    const start = headerEnd + 1;
    const end = start + length;
    if (
      headerEnd < 0 ||
      id !== oid ||
      type !== "blob" ||
      !Number.isSafeInteger(length) ||
      length < 0 ||
      bytes[end] !== 10
    ) {
      throw new CliDiagnosticError(`error: failed to read base Shape file ${filePath}\n`);
    }
    offset = end + 1;
    return { filePath, text: bytes.toString("utf8", start, end) };
  });
}
