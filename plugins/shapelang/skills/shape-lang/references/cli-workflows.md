# Choose a check

Use `shp` below for the verified repository command. Run from the project root.
Without file arguments the CLI discovers `shape/**/*.shape`. Passing files
limits the model. Include required modules and check the complete model last.

## Validate

```bash
shp fmt --check
shp check
```

`fmt` without `--check` rewrites files. Drafts may use
`shp check --allow-unknown-effects`. Only explicit unknown effects become
warnings. Keep final forbids, paths, guards, coverage and bindings strict.

For a working tree, substitute the real target branch for `origin/main`.

```bash
shp check --since origin/main
```

This uses one merge base and includes committed, staged, unstaged and
untracked changes except ignored new files. It includes both paths of a move.
For an exact list, use the same base used to create it.

```bash
shp check --changed-files changed.txt --base-ref origin/main \
  --check-cited-paths --check-loosening \
  --check-source-effects --check-source-relations
```

`--base-model DIR` accepts a mirror of the baseline at repository paths.
Without a base, omit it and `--check-loosening`. Explain that decision edits
and freshness of old attestations and reviews were not compared. Without a Git
repository omit `--check-cited-paths` and verify referenced paths by hand.
`shp coverage --changed-files changed.txt` isolates coverage and omits bindings.

- Compare the `Decision` and `Required` lines with the original claims.
  A decision edit can fail even when no current code depends on it.
  A rule loosening names the violation the edit hid. Only the owner can
  authorize changing a decision.
- Cited paths must exist and implementation and binding globs need a match.
  `shp attest prune --base-ref origin/main` rewrites files. Use it only when
  editing is authorized and inspect the diff. Rerun the final check.
- Changed JS, TS and SQL can reveal a hard delete, truncate or table drop.
  Match the resource's actual storage, including earlier local string constants
  in JS/TS. Check tests, migration rollbacks and dynamic targets manually.
- JS/TS calls through named or namespace relative imports and static HTTP
  registrations can complete a prohibited path, cycle or provider. Inspect
  the cited lines. Ambiguous ownership, computed calls and syntax gaps
  need review. Observations never become authored facts.
- A check exits 0 for a pass, 1 for a failed contract and 2 for usage or
  parse errors. Read warnings even on 0, especially an empty model.
  `--as-of YYYY-MM-DD` gives a reproducible freshness date.
  `--strict-freshness` uses today in UTC.

## Inspect a decision

```bash
shp decisions src/editor/merge.ts tests/editor/autosaves.test.ts
shp explain Editor.mergeAutosaves
shp memory
shp obligations
shp graph show Editor
shp graph stats
shp graph all --kind calls
shp inspect --json
```

Use `decisions --expand-reachable-rules` for full reachable rule details.
Check all relevant kinds before filtering. The graph and inspection output
describe the loaded model. Neither reproduces temporary source observations.

## Draft, question and check

```bash
shp analyze --shape-files shape/audit.shape src/audit/purge.ts
shp ast source --out-dir shape/generated/ast --check src/audit/store.rs
shp ast json --include-ast-layer ast.json
shp author --changed-files changed.txt --component AuditStore --module audit
shp author --changed-files changed.txt --component AuditStore \
  --diff change.diff --prompt --shape-files shape/audit.shape
shp author --changed-files changed.txt --diff change.diff \
  --critic-prompt proposed.shape --shape-files shape/audit.shape
```

Use the repository's full generation inputs when checking a manifest. Review
anchors, calls, candidate effects and fingerprints against the actual source.
Generated unknowns stay in generated context. Author and critic prompts are
provider-neutral text. They do not invoke a model or establish completeness.
Treat snippets and diffs as potentially sensitive. Keep provider selection
and any sending of context under the user's control.

`shp lsp` speaks LSP over standard input and output. Open buffers override
disk content. Save files and use the CLI for the final verdict.
