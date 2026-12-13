---
title: Run Shape in CI
description: Check every pull request against its merge base and give reviewers the information they need to resolve a failure.
---

Use the same command locally and in CI. Run it from the Git root with the
branch the change will merge into.

```bash
shp fmt --check
shp check --since origin/main
```

`--since` compares the working tree to the common ancestor of `HEAD` and
the target. It includes commits, staged and unstaged edits, both sides of
moves, and non-ignored untracked files. It creates no path list on disk.
It also checks strict effects, coverage, docs bindings, guards, cited
paths, decision changes and [source operations](/shapelang/guides/analyzer/).

## The job

Save this as `.github/workflows/shape.yml`. The branch name comes from each
pull request, so the job also works for repositories that use `master`.

```yaml
name: Shape

on: pull_request

permissions:
  contents: read

jobs:
  shape:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0
      - uses: timbrinded/shapelang@v0.11.0
      - run: shp fmt --check
      - name: Check the pull request
        env:
          BASE_REF: ${{ github.base_ref }}
        run: shp check --since "origin/$BASE_REF"
```

The checkout needs enough history to find the common ancestor. With a
shallow checkout, a missing ref or unrelated histories, fix the checkout
and rerun the check. Replacing it with a bare `shp check` would skip the
change comparison.

The working tree includes anything produced by earlier build steps.
Run Shape before generating unrelated files or put ignored build output
outside the model root. Run your project's own generated-context freshness
check if it commits [AST drafts](/shapelang/guides/ast-drafts/).

A push has no pull request base branch. For an existing branch, use the
previous tip from `github.event.before` if it is available locally.
When creating a branch that value is all zeros. Choose an existing target
or explicitly run a model-only check. After a force push, `--since` still
uses a common ancestor.

## Use a supplied path list

An existing review system may already provide an exact list. For a clean
checkout with a branch named `main`, the following checks the committed
diff. Write the list outside the repository so the file cannot include itself.

```bash
paths=$(mktemp)
git diff --name-only --no-renames origin/main...HEAD > "$paths"
shp check --changed-files "$paths" --base-ref origin/main \
  --check-cited-paths --check-loosening \
  --check-source-effects --check-source-relations
```

Use the base that produced the list. Include changed `.shape` files and
deleted paths. A list from a commit diff misses local work. Use `--since`
for that. See [what counts as current](/shapelang/guides/keep-model-current/).

The full check rejects `--allow-unknown-effects`, file selection, alternate
base flags and attempts to disable a check. To enforce a review date, add
`--as-of YYYY-MM-DD`. Use `--strict-freshness` if you want the answer to
depend on the current UTC date.

## Read the result

| What failed | First action |
| --- | --- |
| `forbidden effect in source` | Open the cited operation and verify the table and its final protection. |
| Forbidden path, cycle or provider | Follow the witness, including any calls or routes identified by file and line. |
| `guarded source changed` | Read the decision and the enforcing test. Explain how the edit preserves the property. |
| Coverage or binding | Update the affected model or docs. Attest only the precise unchanged claim. |
| `rule loosening` or `decision edit` | Compare the base decision and the proposed replacement with its owner. |
| Unreadable base | Fix the ref, history or parser incompatibility. The comparison did not finish. |

Start with [diagnostics](/shapelang/reference/diagnostics/) for other
failures. Keep tests, type checking and human review. A checker cannot
tell whether the explanation in a review is true.

## Approve a rule loosening

The default job fails when the model drops a protection. A change can be
intentional and still deserve review. Ask the owner of the **base**
decision to consider the new behaviour and its consequences.

### A reason in the pull request body

This repository separates its checks. The first job keeps semantic rules,
changed-file coverage, guards, bindings, cited paths and source relations
blocking. A second runs the full explicit command above and checks for
a visible reason for every reported decision edit, rule loosening and
forbidden effect in source.

For example, an owner-approved change could carry this section.

```markdown
## Rule loosening

- Revision: HistoryTeam requested a seven-year retention limit in #140.
```

Name the declaration the report identifies and link the owner's actual
request. One line can cover several reports on that resource, so identify
all affected operations. An unreadable base concerns the entire comparison
and uses `base-model`. Review the whole model diff before accepting it.

The [workflow](https://github.com/timbrinded/shapelang/blob/master/.github/workflows/shape-loosening.yml)
reruns on body edits. Its [reason checker](https://github.com/timbrinded/shapelang/blob/master/.github/scripts/check-loosening-rationale.mjs)
can check the text, not whether the owner agrees. A reason never changes
the CLI verdict or satisfies a guard. If you use only the job above, the
failure stays blocking.

### A label from a maintainer

If you use labels instead, restrict approval to maintainers and revisit
it whenever the diff changes. Keep independent checks active. Avoid
skipping the entire job for one approved change.

## Pin the version

Use a release tag such as `v0.11.0` on the setup action. It installs the
tagged version unless you supply `version`. A branch ref with no version
selects the latest release. If you pin the action by commit, also pin
`version: v0.11.0`.

The action supports Linux x64 and ARM64, macOS ARM64 and Windows x64.
It uses `sha256sum` or `shasum` for verification and warns if neither
is available. Keep one installed on self-hosted runners.

## Install without the action

```yaml
- name: Install shp
  run: curl --proto '=https' --tlsv1.2 -LsSf https://github.com/timbrinded/shapelang/releases/download/v0.11.0/install.sh | sh
```

The release installer checks the archive checksum, installs the matching
parser directory and adds the install directory to `GITHUB_PATH`.
[See install options](/shapelang/reference/cli/#shp-update).

## Export the model (optional)

After a successful check, run `shp inspect --json > shape-model.json`.
Consumers should check `schemaVersion`. The export contains the effective
model and its origins. It excludes temporary source observations and can
succeed even when semantic checks fail.

## Claude contract review (optional)

An additional review can compare the actual source changes with the
claims. Give the reviewer the base, exact diff, changed paths and owner
decisions. Ask for separate reports of broken decisions and outdated
descriptions. Include tests cited in `enforced_by`.

See this repository's [review prompt](https://github.com/timbrinded/shapelang/blob/master/.github/prompts/shape-contract-review.md)
and [review workflow](https://github.com/timbrinded/shapelang/blob/master/.github/workflows/shape.yml).
Use read-only tools and skip credential-dependent steps when no credential
is available. Keep the deterministic job independent.
