# Shape

Write the architectural decisions your team wants to keep in `.shape` files.
Run `shp` to see which change breaks a decision, why it matters and who owns it.

## Try a rule

A writing app must keep every revision. Save this as `shape/history.shape`.

```shape
module history

resource Revision : AppendOnly

component RevisionLog {
  grants HardDelete<Revision>
  fn purgeOldRevisions
    effects complete { HardDelete<Revision> }
}
```

`shp check` exits 1. Even with a grant, the resource's protection wins.

```text
error: forbidden effect

RevisionLog.purgeOldRevisions emits HardDelete<Revision>.
Revision has trait AppendOnly.
AppendOnly forbids final HardDelete<Revision>.
```

The [quickstart](https://timbrinded.github.io/shapelang/learn/quickstart/)
starts with a passing model and catches a delete in a changed source file.

## Install

On Linux or Apple silicon macOS, run

```bash
curl --proto '=https' --tlsv1.2 -LsSf https://github.com/timbrinded/shapelang/releases/download/v0.11.0/install.sh | sh
```

On Windows x64, use PowerShell.

```powershell
irm https://github.com/timbrinded/shapelang/releases/download/v0.11.0/install.ps1 | iex
```

## Check a change

From the Git root, substitute your target branch and paths.

```bash
shp decisions src/history/log.ts
shp fmt --check
shp check --since origin/main
```

The change check includes uncommitted work, compares decisions with the
merge base and checks selected operations in changed JavaScript, TypeScript
and SQL. Shape never runs your application. Tests and review still need to
establish what the implementation does.

For [GitHub Actions](https://timbrinded.github.io/shapelang/guides/ci/),
fetch the branch history and pin the setup action.

```yaml
- uses: actions/checkout@v4
  with:
    fetch-depth: 0
- uses: timbrinded/shapelang@v0.11.0
  with:
    version: v0.11.0
- run: shp check --since origin/main
```

## Use with an agent

The [Codex and Claude Code plugin](plugins/shapelang/skills/README.md)
ships six skills under `shapelang--v0.11.0`. Keep `shp` on your PATH.
For Claude Code, run

```text
/plugin marketplace add timbrinded/shapelang
/plugin install shapelang@shapelang
/reload-plugins
```

## Documentation

[Learn Shape](https://timbrinded.github.io/shapelang/) ·
[Language](https://timbrinded.github.io/shapelang/reference/language-syntax/) ·
[CLI](https://timbrinded.github.io/shapelang/reference/cli/) ·
[Diagnostics](https://timbrinded.github.io/shapelang/reference/diagnostics/) ·
[Contribute](CONTRIBUTING.md) · [Release](RELEASING.md) · [BSD-3-Clause](LICENSE)
