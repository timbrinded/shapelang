---
title: Helper APIs
description: How the formatter, editor, language server and authoring tools use the same parser and checker.
---

A good test for a helper is to compare the same example in the editor,
the CLI and the underlying API. A permission error should keep its cause
in all three. If it disappears, check which files, origins and options
each caller supplied.

## API

`@shape/shp-checker` exports these helpers. Paths start at its `src/`.

| Module | Functions |
| --- | --- |
| `formatter.ts` | `formatShapeSource` parses and prints text. `formatShapeModule` prints a parsed module. |
| `editor.ts` | `getEditorDiagnostics`, `getEditorDiagnosticsForDocuments`, `getHoverText`, `getDefinitionLocation`, `getCompletions` and `formatOnSave` |
| `authoring.ts` | `generateShapeUpdateDraft`, `buildShapeAuthorPrompt` and `buildShapeAuthoringBundle` |
| `critic.ts` | `buildShapeCriticPrompt`, `reviewShapeAuthoringProposal` and `formatShapeCriticAdvisories` |
| `analyzer.ts` | `analyzeSourceText`, `compareAnalyzerHintsToShape` and `formatAnalyzerWarnings` |
| `analyzer-bindings.ts` | `analyzeSourceBindings` resolves static local strings and identifies calls and routes in a single file. |

The author and critic build text for a reviewer. Neither runs a provider.
The scanner returns observations. Only [checker rules](/shapelang/inside-shape/rule-evaluation/)
decide when an observation contradicts an enforced decision.

## Shared metadata

Start in `prelude.ts` when changing a built-in trait, effect, relation
kind or context requirement. The editor and prompts read those names
too. `shape-strings.ts` handles reference paths, quoting and codepoint
order. `module-resolution.ts` keeps the checker and critic consistent
about qualified names, local precedence and ambiguous imports.

## Formatter

`formatShapeSource(source, filePath?)` returns either
`{ ok: true, formatted }` or `{ ok: false, diagnostics }`. A parse failure
produces no partial rewrite of that file.

The formatter rebuilds text from the syntax tree. **Comments disappear.**
Put durable reasons in a [rationale or memory](/shapelang/concepts/design-memory/).
Use `shp fmt --check` to inspect the scope before writing.

The printer sorts imports, groups declarations by kind and sorts names
within each group. A component prints owners, grants and functions in
that order. Paths, effect entries, roles, fingerprint expectations and
change entries also have stable ordering. Repeated `guards` and
`protects` blocks merge. The last specified owner or review date wins.
Attestations of the same kind retain their input order.

A formatter regression test should parse the result, check the intended
meaning and format it again. The second pass should change no bytes.

## Editor helpers

`getEditorDiagnosticsForDocuments` checks a complete workspace snapshot.
Pass `workspaceRoots` to classify generated paths and keep one
`IncrementalShapeChecker` in `checker` to reuse work between calls.

```ts
import {
  getEditorDiagnosticsForDocuments,
  IncrementalShapeChecker
} from "@shape/shp-checker"

const checker = new IncrementalShapeChecker()
const workspaceRoots = ["/work/editor"]
const documents = [{
  filePath: "/work/editor/shape/history.shape",
  source: "module history\nresource Revision : AppendOnly\n"
}]
const diagnostics = getEditorDiagnosticsForDocuments(documents, {
  checker, workspaceRoots
})
```

Origins follow the directory in each workspace. Unknown effects are
allowed in `shape/generated/ast/`. A rule hidden there produces
`invalid generated declaration`. An authored file still needs complete
effects, even if it declares a generated module name.

A parse failure returns only parse errors. With valid syntax, imports
resolve across documents. Semantic diagnostics retain their full message
and file. Save the files and run `shp check --since REF` for checks that
need a Git change.

Completion combines keywords, prelude names and declarations. Definitions
include declarations introduced by `add`. A `modify` or `remove` points
to an existing declaration. A complete context reference such as
`RefactorConstraint<fn Editor.mergeAutosaves>` distinguishes two memories
of the same type. Hover uses prelude help or a focused explanation.

## Language server

`packages/shp-cli/src/lsp/server.ts` adapts these helpers to
[`shp lsp`](/shapelang/reference/cli/#shp-lsp).

1. Discover workspace files. Overlay all open buffers, including unsaved
   ones, and sort by path.
2. Check the snapshot with the server's incremental checker. A generation
   counter discards results superseded by a newer edit.
3. Publish diagnostics for current and previously published URIs. An
   empty set clears old errors. Parse errors use their source positions.
   A semantic error uses the first character of its file or the first
   document if the file is unknown.
4. Convert one-based helper positions to zero-based UTF-16 protocol
   positions. Use the full reference under the cursor. Completion
   replaces the whole typed prefix of a phrase such as `forbid path`.

## Critic

`reviewShapeAuthoringProposal` parses the existing modules and proposed
update. A parse error stops the review. Otherwise it returns the prompt
and sorted advisories.

- For a guarded function, resolve the component and check whether a
  changed source has a matching `satisfies` reference in the proposal.
  The full checker validates the review, its evidence and its currency.
- For destructive effects, inspect runs of added lines in files present
  in both the diff and the supplied path list. Compare hints against the
  existing and proposed declarations. Keep missing effects. Target and
  attribution warnings belong to [`shp analyze`](/shapelang/guides/analyzer/).

A fragment may omit the function or local constant that explains it.
Read the complete file before acting on a warning. See the
[authoring procedure](/shapelang/guides/authoring/) for a worked review.
