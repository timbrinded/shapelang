---
title: Langium Grammar
description: Change the grammar without breaking existing identifiers, generated code or the formatter.
---

The grammar lives in `packages/shp-checker/src/language/shape.langium`.
Start at `ShapeModule`. An optional module name comes first, then imports,
then declarations. `Declaration` lists the 15 top-level forms.
[Language Syntax](/shapelang/reference/language-syntax/) is the reader's
reference. This page covers changes to the parser.

## Location and regeneration

The root `langium-config.json` tells Langium where to read and write.
Edit the grammar and run

```bash
bun run langium:generate
git diff -- packages/shp-checker/src/language/generated
```

Review and commit the regenerated `ast.ts` (node types and guards),
`grammar.ts` (serialised grammar) and `module.ts` (services). CI regenerates
them and checks for a clean diff.

The hand-written `language/shape-module.ts` combines the generated services
with Langium. `parseShapeModule` in `parser.ts` returns a parsed module or
diagnostics. Put meaning in [lowering](/shapelang/inside-shape/fact-lowering/)
and [rules](/shapelang/inside-shape/rule-evaluation/).

## Keywords are global

Quoting an identifier in the grammar reserves it everywhere.
Adding `'role'` took `role` out of the names available for functions and
module segments. `Role` still works because case matters.

A useful example is `protects { shape PreserveInline, description }`.
`ProtectsPropertyKind` explicitly accepts `description` because it is
already reserved. It accepts `shape` as an ordinary ID. Reserving `shape`
would break `shape.generated.ast`.

## Grammar decisions to preserve

- Keep `who` and `when` single-valued. The formatter must never change
  which owner or date wins.
- Separate `protects` entries with commas because a value is optional.
  Guard entries start with `on_change` or `forbid` and delimit themselves.
- Keep each `enforced_by` reference on its own repeatable member so the
  diff shows exactly which test moved.
- Put `transform` labels on `modify fn`. A `when T has Trait` clause
  introduces a rule subject. Keep candidate effects separate from
  complete summaries.

## Grammar change checklist

1. Test one accepted and one rejected form in `parser.test.ts`. Include
   an existing identifier that might become a keyword.
2. Update `SHAPE_RESERVED_WORDS` in `ast-generation-utils.ts`, the
   highlighter in `docs-site/src/syntax/shape-language.mjs` and relevant
   completions and hovers in `editor.ts`.
3. Check formatter round trips, generated drafts and authoring prompts.
   Add lowering and diagnostics for any new meaning.
4. Update `shape/language.shape`, relevant bindings and the syntax
   reference. Verify complete example blocks with `bun run docs:check`.
5. Regenerate, test and typecheck. Follow the
   [contributor checks](https://github.com/timbrinded/shapelang/blob/master/CONTRIBUTING.md)
   before opening a pull request.
