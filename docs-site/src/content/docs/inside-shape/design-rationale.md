---
title: Design Rationale
description: Why Shape separates authored claims, source evidence and the decisions a reviewer still has to make.
---

Imagine reviewing a cleanup job in a service you barely know. You need
to find the table it touches, see who can delete from it and understand
why the team keeps old records. Shape gives those questions stable names.

## What the checker can infer from code

A codebase contains more behaviour than a small checker can infer.
A query builder may defer work. A callback may run in another process.
A name like `save` could mean append, update or replace.

Shape checks the claims a team is prepared to maintain. A change check
can also test specific observations against them. For example, a call to
`deleteFrom` with a known table can contradict a final forbid even if the
author omits the effect. A clean scan leaves open what happens inside a
wrapper. See the [limits of source checks](/shapelang/guides/analyzer/#limits).

## Why explicit claims

Consider this small model.

```shape
module history

resource Revision : AppendOnly

component RevisionLog {
  grants Append<Revision>
  fn save
    source ts("src/history/log.ts#save")
    effects complete {
      Append<Revision>
    }
}
```

The component may append. The function claims to append. The resource
forbids hard deletion. A reviewer can challenge any one of those
claims without guessing what the others meant.

## Why explicit syntax

`resource` and `component` identify the two sides of a permission.
`grants` records authority. `effects complete` commits the author to a
statement about behaviour. `source` tells the next reader where to look.

These words also make a diff useful. Adding a grant widens authority
for every function in the component. Adding an effect describes one
function. Those edits deserve different questions.

## Why memory is typed

“Keep this sort” is easy to miss in a review. A
[typed memory](/shapelang/concepts/design-memory/) can name the function,
explain that upstream saves arrive out of order, link the test that
exercises the fault and ask for another review when either file changes.
The checker can establish whether a review was recorded. A person still
has to decide whether its evidence is convincing.

## Why diagnostics matter

An error should explain what went wrong and what to inspect next.
If `save` starts deleting history, name the effect, the resource and
the final forbid. Include the declaration paths, evidence and any
recorded owner. Suppress the missing-grant message for that effect.
Granting a forbidden operation would leave the real problem untouched.

## Agents and review

An agent can draft a map and highlight missing claims. Keep uncertainty
visible with `effects unknown` until someone reads the implementation.
Keep generated context separate from reviewed policy. Compare decisions
against the [base model](/shapelang/reference/cli/#base-model) so a
passing head cannot quietly replace the promise it was meant to keep.

## Design pressure

Before adding language features, write down the contradictory claims,
the evidence a reviewer could verify and the error that would help them
act. If two runs over the same inputs could reasonably disagree, consider
making it a review question or an advisory tool instead.
