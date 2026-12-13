---
title: Relations and Graph Rules
description: Keep the public feed away from drafts, restrict who serves a route and prevent callback cycles.
video:
  name: shape-relations
  caption: "In 52 seconds, follow a public feed to private drafts and see why the path rule rejects the shortcut."
---

A public feed must never reach private drafts. Checking only the feed's
own permissions misses an important case. What if it calls a recommender
that reads drafts?

A **relation** names a link. A **rule** can follow several links and
reject a path even when each individual function has permission to run.

## Relations

Save this as `shape/feed.shape` in a practice repository.

```shape
module feed

resource PrivateDraft

component Feed {
}

component Recommender {
  grants Read<PrivateDraft>
  fn recommend
    source ts("src/recommend.ts#recommend")
    effects complete {
      Read<PrivateDraft>
        evidence ts("src/recommend.ts#recommend")
    }
}

relation FeedCallsRecommender {
  kind calls
  connects Feed -> Recommender
}

rule no_feed_to_drafts {
  forbid path Feed -> PrivateDraft over calls or provides
}
```

`shp check` rejects this model. Read the middle of the diagnostic.

```text
rule no_feed_to_drafts rejects this dependency path:
  calls FeedCallsRecommender: Feed -> Recommender
  effect Recommender.recommend declares Read<PrivateDraft>
witness: Feed -> Recommender -> PrivateDraft
```

The **witness** is a concrete route that breaks the rule. A useful fix
is to give the public feed a recommender that reads only published
stories. Removing the `calls` declaration would leave the dependency
in the code.

### Endpoint resolution

Declare relations at the top level. Give each a unique, stable name,
one `kind` and one `connects` list. An endpoint is a component or a
resource. Shape resolves local names before imports. Qualify an ambiguous
import with `module::Name`. If the same endpoint could be both a component
and a resource, give the two things distinct names.

## Kinds and traversal

Choose the kind by the dependency you want rules to follow.

| Kind | Write | Steps available to rules |
| --- | --- | --- |
| `calls` | `A -> B` | A to B |
| `callbacks` | `B -> A` | B to A, in the written direction |
| `provides` | `Component -> Resource` | Component to resource |
| `coordinated_call` | `A -> B -> C` | A to B, then B to C |
| Custom, such as `generated_from` | `A -> B` or `{ A, B }` | None |

The first three kinds require exactly two ordered endpoints. A
coordinated call can connect two or more in sequence. Only `provides`
requires particular endpoint types. A custom kind may be ordered or
unordered. Use it for links such as provenance.

Here the editor calls the revision log. The callback creates a return
path. The coordinated write connects three participants in a single
relation.

```shape
module editor

resource Revision
component Editor {}
component RevisionLog {}

relation EditorCallsLog {
  kind calls
  connects Editor -> RevisionLog
}

relation LogCallsEditor {
  kind callbacks
  connects RevisionLog -> Editor
}

relation RevisionWritePath {
  kind coordinated_call
  connects Editor -> RevisionLog -> Revision
  roles { Editor as caller, RevisionLog as writer }
  summary "The editor writes revisions through the log."
}

relation RevisionLineage {
  kind generated_from
  connects Revision -> RevisionLog
}
```

![The call and callback form a cycle, the coordinated write contributes two steps and the lineage link contributes none.](../../../assets/diagrams/relation-traversal.svg)

## Validity

- List each endpoint once. Use `roles` to label participants, with at
  most one role per endpoint. Roles and `summary` help readers. They do
  not change traversal.
- Only `expects` may repeat. It pins a resource endpoint to a
  [fingerprint](/shapelang/guides/ast-drafts/#promote-and-pin-reviewed-claims).
  A changed or missing hash gives `stale fingerprint expectation`.
- Fix invalid relations first. Missing members, repeated endpoints or
  the wrong count or order can keep a relation out of the graph.
  A check cannot follow an unresolved endpoint.

## Graph rules

Put the constraint in a named `rule`. Attach a
[rationale](/shapelang/concepts/design-memory/#give-a-rule-its-reason)
to tell people who made the decision and why. The checker can show that
reason beside the error.

### `forbid provides`

Only the publisher may serve public stories. This example fails because
the editor registers as another provider.

```shape
module publishing

resource StoryEndpoint {
  storage http.route("/stories")
}

component Publisher {}
component Editor {}

relation EditorProvidesStories {
  kind provides
  connects Editor -> StoryEndpoint
}

rule publisher_only_story_endpoint {
  forbid provides StoryEndpoint except Publisher
}
```

Each offending provider gets an error. Omit `except Publisher` to reject
every provider. The exception accepts one component. A grant or a read
of the resource does not make its holder a provider.

With `shp check --since origin/main`, a [route registration](/shapelang/guides/analyzer/#source-relations)
in changed code can reveal the same conflict even if the model leaves
out the relation.

### `forbid path`

Use this for an indirect dependency like the one in the feed example.
Start and end at different, declared endpoints. List the kinds to follow
after `over`. Direction matters.

- `over calls` follows calls only.
- `over calls or provides` also follows providers **and** any authored,
  complete function effect from a component to the affected resource.
  That last step is how Shape reaches `PrivateDraft` in the example.
- A grant alone, `owns`, unknown effects and generated functions supply
  no effect step. Provider and cycle rules never use effect steps.
- A custom or misspelled kind in the list makes the rule invalid.

The change check can also follow a
[relative import that is called](/shapelang/guides/analyzer/#source-relations).
It checks the observed link alongside authored relations. A missing or
ambiguous source reference can leave that link invisible.

### `forbid hypercycle`

Add this rule to the **editor** example.

```shape
rule no_runtime_cycle {
  forbid hypercycle over calls or callbacks
}
```

Run `shp check`. Look for the return path.

```text
rule no_runtime_cycle rejects this hypercycle:
  calls EditorCallsLog
  callbacks LogCallsEditor
witness: Editor -> RevisionLog -> Editor
```

Omit `over` to search all traversable kinds. A cycle rule can catch a
loop through several steps of a coordinated call. Giving a real dependency
a custom kind can hide it from traversal. The
[base comparison](/shapelang/reference/cli/#rule-loosening-and-decision-edits)
checks whether a new or renamed custom link would break a rule if read as
a dependency.

### Witnesses

Each path or cycle clause shows one shortest witness. Ties use the
endpoint sequence, then kind and relation name in codepoint order.
A relation wins over an effect between the same endpoints. A cycle
starts at its smallest vertex and lists each relation once. A path
shows one line per step, so the same relation can appear twice.

Rerun the check after fixing a route. Another path may still exist.

## Inspecting the graph

| Question | Command |
| --- | --- |
| How large is the graph? | `shp graph stats` |
| What connects to this component? | `shp graph show Editor` |
| Which calls did we declare? | `shp graph all --kind calls` |
| Which functions reach this resource? | `shp explain PrivateDraft` |
| Which decisions govern it? | `shp memory` |

`shp graph` displays modeled relations. To reproduce the evidence from a
source line in a failed check, rerun that check with the same change and
base. See [Rule Evaluation](/shapelang/inside-shape/rule-evaluation/) for
the search algorithm.
