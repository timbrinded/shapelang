---
title: Checker Pipeline
description: Trace an input from parsing to diagnostics and see what the incremental checker can reuse.
---

An error in a model can come from three places. The text may fail to
parse, the resulting claims may contradict one another, or the change
may break a decision in the base. Start with the result's `exitCode` and
the files named in the diagnostic.

![A parse error stops the check before lowering. Valid modules share one model for rules, bindings and sorted diagnostics.](../../../assets/diagrams/checker-pipeline.svg)

## Phases

Paths below start at `packages/shp-checker/src/`.

1. **Parse.** `checkShapeFiles` reads every requested file and calls
   `parseShapeModule`. A read or parse failure returns all parse diagnostics
   and stops. Checking the remaining files alone could invent missing names.
2. **Lower.** `checker/lowerer.ts` indexes all declarations, applies the
   changes and builds one effective model. Imports, duplicate names and
   replacements can cross file boundaries. See [Fact Lowering](/shapelang/inside-shape/fact-lowering/).
3. **Check.** `checkLoweredShapeModel` combines lowering diagnostics with
   [semantic checks](/shapelang/inside-shape/rule-evaluation/) and then
   bindings. It applies the draft warning policy, sorts diagnostics and
   includes facts if requested.
4. **Compare.** With `checkLoosening`, `checkEffectiveShapeModel` checks
   variants with previous decisions restored and compares the base and
   head. It includes the resulting errors in the final order and returns
   review notes separately in `decisionChanges`.
5. **Present.** `formatDiagnostics` reads the result. The CLI prints
   messages and uses the result's exit code. A formatting change here
   cannot change the verdict.

## Entry points

`@shape/shp-checker` exports three ways to enter the pipeline.

| Use | Supply | What it does |
| --- | --- | --- |
| `checkShapeFiles` | Paths and options | Reads and parses each file, determines its origin and checks all modules together. |
| `checkShapeModules` | Parsed modules or `CheckModuleInput[]` | Starts at lowering. Supply `filePath` for provenance and `origin` for generated AST. Unmarked inputs are authored. |
| `IncrementalShapeChecker.check` | A complete snapshot and options | Caches parsed documents and the head model. Uses the same checks and base comparison. |

File-based checks classify a normalised path beneath `shape/generated/ast/`
as generated. A module name alone has no such effect.
`repoRoot` defaults to the working directory.

### What the caller provides

Shape's rules never open source files or invoke Git. The CLI obtains
the change and its base, reads selected source files and supplies ordinary
data to the checker. A library caller controls the same scope through
`CheckOptions`.

| Options | Purpose |
| --- | --- |
| `changedFiles`, `deletedFiles` | Review paths for coverage, bindings, moves and guards. Deletions are a subset of the change. |
| `baseModules` | Establish current attestations, guards, reevaluations, moves and binding changes. |
| `checkLoosening` | Compare previous protections. Requires `baseModules`. |
| `compareHeadFilesOnly` | Limit decision edits to matching head file paths for a partial check. |
| `repositoryFiles` | Check cited paths and whether implementation and binding globs match files. |
| `sourceEffectHints` | Test static destructive operations against final forbids. |
| `sourceRelationHints` | Include observed calls and providers in graph checks for this run. |
| `freshnessDate` | Compare against a real ISO date supplied by the caller. An invalid date throws. |
| `enforceBindings` | Defaults to true. The coverage command disables bindings. |
| `allowUnknownEffects` | Downgrade only unknown effects for local drafting. |
| `includeFacts` | Return the optional sorted `facts` list. |

A summary of the base is enough to check freshness of review evidence.
Restoring an old rule needs the declarations themselves. The full and
incremental paths share both operations.

## Pass condition and exit codes

| Code | Meaning |
| --- | --- |
| `0` | No blocking diagnostic. Read the warnings and decision changes. |
| `1` | A model was built and at least one check failed. |
| `2` | File input or parsing failed. There is no checked model. |

Stale attestations and ungoverned changed files are warnings. Unknown
effects are warnings only in draft mode. A [CLI usage error](/shapelang/reference/cli/#exit-codes)
can also return `2` before a check begins.

## Determinism

The checker receives a date rather than reading the clock. Semantic
diagnostics sort by kind, then rendered text in codepoint order. Facts
sort by their JSON representation. Parse failures retain path order with
lexer errors before parser errors. The CLI sorts discovered files and
preserves explicit argument order.

Graph searches choose a [canonical witness](/shapelang/inside-shape/rule-evaluation/#graph-witnesses).
`behavioural/determinism.test.ts` checks repeated runs and reordered
declarations.

## Incremental checking

Keep one instance per workspace. Supply every current document each time.
Omitting a path removes the document. Duplicate paths throw a `TypeError`.

```ts
import { IncrementalShapeChecker } from "@shape/shp-checker"

const checker = new IncrementalShapeChecker()
const documents = [{
  filePath: "shape/history.shape",
  source: "module history\nresource Revision : AppendOnly\n"
}]

const first = checker.check(documents, { includeFacts: true })
const again = checker.check(documents, { includeFacts: true })
console.log(first.result.ok, again.invalidation.diagnostics)
// true, "reused"
```

| What changed? | Parsing | Head model | Diagnostics |
| --- | --- | --- | --- |
| First call | All files | Build | Compute |
| Source, explicit origin, addition or removal | Only new or changed files | Rebuild | Recompute |
| Root changes an implicit origin | Reuse | Rebuild | Recompute |
| Other options, including base decisions and source hints | Reuse | Reuse | Recompute |
| Identical snapshot and options | Reuse | Reuse | Reuse |

A parse failure discards the model. Changes to options alone can reuse
the parse errors until a document changes. Returned results are cloned,
so modifying one cannot corrupt the cache. The invalidation report lists
changed, reused and removed paths. A change to the base counts even when
it has no file path and only the rule text differs.

## Where changes belong

- Syntax and parsing live in [the grammar](/shapelang/inside-shape/langium-grammar/)
  and `parser.ts`.
- `checker/model.ts` owns the data types. `checker/lowering/` builds them.
  `checker/symbols.ts` resolves names and `checker/derivations.ts` answers
  questions shared by rules and queries.
- `checker/api.ts` assembles check results. `checker/incremental.ts` owns
  reuse. `checker/diagnostics.ts` controls wording and order.
- `checker/query.ts`, `checker/inspection.ts` and `checker/path-decisions.ts`
  serve user queries. [Editor and authoring helpers](/shapelang/inside-shape/formatter-editor-authoring/)
  use these same definitions.
