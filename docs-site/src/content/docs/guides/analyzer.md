---
title: Analyzer Hints
description: Find missing destructive effects, trace a forbidden call and check who may serve a route.
---

A cleanup job deletes old revisions. There are two questions to ask.

- **Does the model admit the delete?** Run `shp analyze` with the model.
- **Does the project allow it?** Run `shp check --since origin/main` with
  the branch you intend to merge into.

A model can accurately describe a forbidden change. That is why a clean
analyzer report can accompany a failed check.

## Two modes

Use the [quickstart](/shapelang/learn/quickstart/#make-it-fail) just after
creating `src/history/purge.ts`. This line is enough to cause a problem.

```typescript
const table = "revisions"
// Inside purgeOldRevisions
db.deleteFrom(table)
```

First ask what the scanner sees. It prints one line per hint and exits `0`.

```text
$ shp analyze src/history/purge.ts
src/history/purge.ts:4 HardDelete target=revisions db.deleteFrom(table)
```

Now supply the model. Use repository-relative paths from the root. If
the model spans several files, list them with commas. This command reads
only the Shape files you give it.

```text
$ shp analyze --shape-files shape/history.shape src/history/purge.ts
warning: analyzer hint missing from shape effects

src/history/purge.ts:4 suggests HardDelete.
suspected target: revisions
evidence: db.deleteFrom(table)
```

A comparison warning goes to stderr and sets exit status `1`. If you add
the forbidden effect as shown in the quickstart, the comparison prints
`Shape analyzer found no mismatches.` and exits `0`. The change check
still fails. `Revision` is append-only, so the fix is to remove the delete.

## Recognised patterns

`shp analyze` reads `.sql` files as SQL. It applies JavaScript and
TypeScript patterns to everything else. Use it for these forms.

| Operation | Effect | Target |
| --- | --- | --- |
| `DELETE … FROM t` | `HardDelete` | Table after `FROM` |
| `TRUNCATE [TABLE] t` | `Truncate` | Each table |
| `DROP TABLE [IF EXISTS] t` | `DropStorage` | Each table |
| `.deleteFrom(t)`, `.truncate(t)`, `.dropTable(t)` | Corresponding effect above | Literal string or local string constant |
| `prisma.item.delete()`, `tx.item.deleteMany()` | `HardDelete` | Model property `item` on either receiver |
| `db.delete(items)`, also on `tx` or `trx` | `HardDelete` | Table identifier |

For a string argument, Shape can follow an earlier `const` in the same
file, including a chain of constants. It respects shadowing. A parameter
named `table` hides an outer constant with that name. If the scanner sees
the operation but cannot establish its target, the hint may omit `target=`.

For embedded SQL, use a static string or template. Shape decodes string
escapes. A local constant counts where a supported call uses it.

```typescript
const statement = "DELETE FROM revisions"
db.execute(statement)
```

Here the diagnostic points to `db.execute(statement)`. Defining the
string alone produces no finding. The scanner recognises

- `execute` and `executeQuery` on `db`, `tx` and `trx`
- `$executeRaw` and `$executeRawUnsafe` on `prisma`, `tx` and `trx`
- `.query(…)` and `.raw(…)` on any receiver, and a standalone `sql` tagged
  template, **only when the first statement is destructive**.

A destructive keyword must start a statement. Comments and newlines may
separate keywords. The scanner skips quoted text, including PostgreSQL
dollar-quoted bodies. A list of tables produces separate hints.

## How comparison works

**File.** Match the path against function `source` and effect `evidence`.
Shape normalises slashes and a leading `./`. An absolute path and a relative
path can still disagree. Only `effects complete` contributes declarations,
including entries in `add fn` and `modify fn`. File-only evidence for an
anchored source in the same file keeps that anchor.

**Function.** A named declaration, method or block-bodied assigned arrow
can supply a bare name, such as `purge`. The innermost recognised function
wins. Shape tries an exact `#purge` first. A qualified `#Store.purge` is
different. Next it looks for the effect on a file-only reference. For a
hint with a target, competing anchored declarations make that fallback
ambiguous. A hint with no function name can also use a single anchored
declaration of that effect.

**Target.** When known, the target must identify a declared resource by
name or `storage`. Library calls ignore case and underscores, so
`documentRevisions` matches `document_revisions`. Singular and plural names
differ. SQL compares each part of `schema.table`. Quoted parts are exact,
unquoted parts ignore case and both names need the same number of parts.

## Warnings

| Message contains | Check first |
| --- | --- |
| `missing from shape effects` | Does the right function cite this file and declare the effect? |
| `target does not match` | Compare the suspected target with resource names and storage values. |
| `could not be attributed` | Check the listed anchors. Split broad file references or correct the symbol. |

## Gate

`shp check --since origin/main` reads existing changed JS, JSX, TS and TSX
files, including `.mjs`, `.cjs`, `.mts` and `.cts`, plus SQL for destructive
effects. With an explicit path list use `--check-source-effects` and
`--check-source-relations`. See [Run Shape in CI](/shapelang/guides/ci/).

The effects check asks whether a known target has a final forbid on the
observed operation. It tries storage values first, then the resource name.
For this check a bare table can match a qualified one. That keeps
`DELETE FROM public.revisions` visible when the model says `revisions`.
A match fails with [forbidden effect in source](/shapelang/reference/diagnostics/#error-forbidden-effect-in-source)
even for an ungoverned or attested file. If the file already declares the
same forbidden effect on the resource, the ordinary model error covers it.

Both source checks skip `*.test.*`, `*.spec.*`, and files under `test/`,
`tests/` or `__tests__/`. The effects check also skips rollbacks in
`migration/` and `migrations/`. These include `down` functions, `.down.sql`
files and SQL down sections marked by `migrate:down`, `+migrate Down` or
`+goose Down`. Review those paths directly. Seed scripts still count.

## Source relations

Consider this change in a public feed.

```typescript
import { readDrafts as load } from "../drafts.js"

export function feed() {
  return load()
}
```

If the feed owns this file and a single component declares a source such
as `src/drafts.ts#readDrafts`, the check follows that call. A forbidden
path can now show the call site and the callee's declared read. An unused
import alone contributes nothing.

- **Caller.** Shape first tries the enclosing function's `file#symbol`.
  In a shared file, `src/feed.ts#feed` can distinguish the public feed
  from an editor in the same file. Next it looks for one component
  citing the file. If none does, it tries implementation paths with
  `conforms_to`. Ambiguous matches stop the search.
- **Callee.** A direct call must resolve to a relative named or namespace
  import. Import aliases, earlier local `const` aliases, extensionless
  paths, directory indexes and common `.js` imports of TypeScript files
  work. The imported name must resolve
  to one component through a `file#symbol` reference.
- **Provider.** A static registration such as
  `router.get("/stories/:id/preview", preview)` can serve a resource with
  `storage http.route("/stories/:story")`. Parameter names and trailing
  slashes do not matter. Descendants match at segment boundaries.
  `/stories-old` falls outside `/stories` and `/` matches only itself.

Shape recognises `registerRoute(path, handler)` and the methods `get`,
`post`, `put`, `patch`, `delete`, `options`, `head` and `all` on `app`,
`router`, `server` or `fastify`. The first argument must resolve to an
absolute route, with a second argument present.

These observations supplement [path, cycle and provider rules](/shapelang/concepts/relations/)
for this check. They never grant permission, count as a model update or
appear in the saved model. Generated declarations cannot establish ownership.

## Limits

Read the source before accepting a result. A delete in dead code can
produce a hint. A SQL fragment built at runtime, a `WITH … DELETE`, an
interpolated template, a wrapper call or dynamic dispatch can go unseen.
A parse error can prevent binding imports and constants. Ambiguous
ownership prevents an inferred edge. The scanner cannot establish all
reads, writes or runtime effects, and it never executes the application.
