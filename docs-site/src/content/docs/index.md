---
title: Shape
description: Write architecture decisions in your repository and check them against each change.
template: splash
video:
  name: shape-introduction
  caption: "In 73 seconds, see how a share button could expose private drafts and how Shape catches the change."
hero:
  tagline: Record the decisions your software must preserve. See which ones a pull request would break.
  actions:
    - text: Try Shape
      link: /shapelang/learn/quickstart/
      variant: primary
    - text: Read the design rationale
      link: /shapelang/inside-shape/design-rationale/
      variant: secondary
---

## An example

A writer can restore yesterday's draft because the app keeps every revision.
A new cleanup job would delete old rows. How will the person reviewing that
job know what the app promised?

Record the promise in `shape/history.shape`.

```shape
module history

resource Revision : AppendOnly {
  storage postgres.table("revisions")
}

rationale KeepHistory : DesignRationale<resource Revision> {
  applies_to resource Revision
  summary "Writers must be able to restore any earlier revision."
  who { owner HistoryTeam }
}
```

`AppendOnly` rules out hard deletes, truncation and dropping storage.
The `storage` line connects that decision to the table in the code.
The rationale gives a reviewer the reason and the team to ask.

Run `shp check --since origin/main` at the Git root. If a changed file
contains `db.deleteFrom("revisions")`, the check can point to the call,
the protection and the decision it would break. This works even if the
author forgot to update the model.

[Try the complete example](/shapelang/learn/quickstart/).

## What Shape checks

A **model** is the set of `.shape` files loaded together. A **claim** is
something a person or agent wrote in that model, such as “the editor appends
revisions”. A **rule** limits what those claims may permit.

| Question | Where to look |
| --- | --- |
| Can this component delete history? | [Resources, grants and effects](/shapelang/concepts/effect-model/) |
| Could a public feed reach private drafts indirectly? | [Relations and paths](/shapelang/concepts/relations/) |
| Why must we sort autosaves, and who should review a change? | [Design memory](/shapelang/concepts/design-memory/) |
| Did a change to a governed file get a model or docs update? | [Coverage and bindings](/shapelang/guides/keep-model-current/) |

## Where Shape sits in review

1. **Before editing**, ask `shp decisions src/history/log.ts` which recorded
   decisions affect the file. Follow the links to the source and tests.
2. **While editing**, update the claims alongside the code. Run `shp check`
   to catch contradictions in the model.
3. **Before merging**, run `shp fmt --check` and `shp check --since origin/main`
   with your own target branch. [Use the same check in CI](/shapelang/guides/ci/).

## The boundary

![Shape checks claims and selected changed source without running the application.](../../assets/diagrams/product-boundary.svg)

A pass means the checked claims agree and the requested checks found no
violation. A dynamic table name, missing caller or inaccurate review statement
can still hide a problem. Read the [source check limits](/shapelang/guides/analyzer/),
run the tests and compare the code with its claims.

If you have a failure, start with the [diagnostic](/shapelang/reference/diagnostics/).
For exact syntax, use the [language reference](/shapelang/reference/language-syntax/)
or the [CLI reference](/shapelang/reference/cli/).
