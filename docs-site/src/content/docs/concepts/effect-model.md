---
title: Effect Model
description: Tell Shape what code may do to a resource and what a function actually does.
video:
  name: shape-effect-model
  caption: "In 55 seconds, see why the append-only rule stops a cleanup job even when it has a delete grant."
---

A writing app lets authors restore old drafts. Its history service may
append a revision and read previous ones. It must never destroy them.

These are three different claims. A **resource** names what matters. A
**grant** records what a component may do. A function's **effects** record
what the code does. Shape checks those claims against one another.

```shape
module history

resource Revision : AppendOnly {
  storage postgres.table("revisions")
}

component RevisionLog {
  owns Revision
  grants Append<Revision>
  grants Read<Revision>
  fn appendRevision
    source ts("src/history/log.ts#appendRevision")
    effects complete {
      Append<Revision>
        evidence ts("src/history/log.ts#appendRevision")
    }
  fn listRevisions
    source ts("src/history/log.ts#listRevisions")
    effects complete {
      Read<Revision>
        evidence ts("src/history/log.ts#listRevisions")
    }
}

component Editor {}

relation EditorCallsLog {
  kind calls
  connects Editor -> RevisionLog
}
```

Run `shp explain Revision`. You should find two functions that use the
resource and three operations that no function may perform on it.

![Editor calls RevisionLog, which can append to Revision while AppendOnly protects the history.](../../../assets/diagrams/model-map.svg)

## Resources

Name the thing you want to protect at the level of the decision. A table,
queue, secret, endpoint or domain object can all be resources. Give two
things separate names if different rules should apply to them.

- `storage postgres.table("revisions")` links the resource to the name
  the code uses. The [source check](/shapelang/guides/analyzer/) can then
  connect `db.deleteFrom("revisions")` to `Revision`. Shape doesn't guess
  plurals. The same idea works for `storage http.route("/stories")`.
- `fingerprint provider("value")` records a hash. A relation can pin that
  value and ask for review when it changes. Each provider can appear once
  per resource. See [AST drafts](/shapelang/guides/ast-drafts/).

## Traits and final forbids

A trait gives a name to a protection you want to reuse. Be precise about
the promise. **`AppendOnly` alone permits an update if the component has
the grant.** It forbids `HardDelete`, `Truncate` and `DropStorage`.
If existing revisions must also be immutable, make that explicit.

### Declaring a trait

```shape
module history

trait Immutable<T: Resource> {
  forbid final Update<T>
}

resource Revision : AppendOnly, Immutable
```

Here `T` stands for the resource carrying the trait. The last line binds
it to `Revision`. A trait member written `forbid final Update` also applies
to `Update<Revision>`. Run `shp explain Revision` to see all four forbids.

| Member | What the checker does |
| --- | --- |
| `forbid final Effect<T>` | Rejects the matching effect on the resource. |
| `require_context Context<T>` | Requires [design context](/shapelang/concepts/design-memory/) on the target. |
| `allow Effect<T>` or `require Effect<T>` | Parses and formats the member without enforcing it. |
| `forbid Effect<T>` | Reports `invalid trait`. Use `forbid final` for a protection. |

### Prelude traits

The prelude supplies `AppendOnly`. It also supplies markers such as
`Persistent`, `Ephemeral`, `PII`, `Secret`, `Public`, `External` and
`Internal`. A marker has no effect policy on its own. For instance, to
prevent exports of secrets you need a rule.

Avoid reusing prelude names. A local replacement shadows the original in
its module. One in a file without a module can shadow it everywhere.
Omitting a prelude protection produces
[weakened prelude trait](/shapelang/reference/diagnostics/#error-weakened-prelude-trait)
and the protection still applies.

### Rule-derived final forbids

```shape
module privacy

resource SigningSecret : Secret

rule keep_secrets_local {
  forbid final Export<T>
  when T has Secret
}
```

The rule applies to every resource marked `Secret`, including
`SigningSecret`. Bind one subject. Several `when` clauses may narrow it
and must all hold. The condition trait takes no parameters or one
parameter bound to `Resource`. A bare `forbid Export<T>` is invalid.

### Nothing waives a final forbid

A grant, an `unsafe` marker, a written reason, an attestation and a
reevaluation all leave a final forbid in force. An error can quote the
[reason and owner](/shapelang/concepts/design-memory/#give-a-rule-its-reason)
so the author knows whom to ask.

If the team needs to change a decision, make the change visible. The
[base comparison](/shapelang/reference/cli/#rule-loosening-and-decision-edits)
can report a lost protection even when no code currently depends on it.
Review renamed effects, removed targets and moved storage references
carefully. Code can keep performing an operation after the model stops
describing it.

## Components, ownership, and grants

A component contains `owns`, `grants` and `fn` entries in any order.

- `owns Revision` documents responsibility. Shape checks the resource
  exists. Multiple owners are possible. Ownership adds no permission
  or [graph edge](/shapelang/concepts/relations/).
- `grants Append<Revision>` covers every function in this component.
  Another component needs its own grant. The effect name and resolved
  resource must both match.

Apply a protective trait such as `AppendOnly` to the resource.
Applying it to a component or function produces `invalid trait application`.

## Function summaries

Write the function name, any traits, then `source`, `description`,
`unsafe` and the effect summary, in that order. Only the name and summary
are required. Policy metadata follows the summary.

### Unknown and complete effects

| Write | When |
| --- | --- |
| `effects unknown` | You have yet to inspect the code. Strict checking rejects this in an authored file. |
| `effects complete {}` | You have checked that there are no material effects. |
| `effects complete { Read<Revision> }` | Reading revisions is the only material effect. |

During drafting, `shp check --allow-unknown-effects` turns unknowns into
warnings. Finish with a strict check. Generated functions under
`shape/generated/ast/` may stay unknown. They never count as an authored
update for [coverage](/shapelang/guides/keep-model-current/).

### Unsafe functions

Use `unsafe` to surface an exceptional operation for review.

```shape
module migration

resource Revision : AppendOnly

component HistoryMigration {
  grants Update<Revision>
  fn backfillRevisions
    unsafe effects complete {
      Update<Revision>
    }
    requires MigrationWindow
    reason "Backfill the schema version on existing revisions."
    expires "2027-01-31"
}
```

Shape requires a capability, a nonempty reason and an expiry. A reviewer
must check the capability and date. Shape checks their presence and
still applies every grant and forbid.

## Source and evidence

Use `source` once per function to locate the implementation. Put
`evidence` on each effect when the important operation is elsewhere.
Prefer `tag("path#symbol")`. Cite the file alone when there is no stable
symbol. Tags such as `ts` and `rust` are labels.

Coverage compares paths, ignoring anchors and line suffixes. Cited-path
checks can catch a missing file. Neither verifies that the cited symbol
does what you say. Follow the reference in review.

## Check order

1. An unknown authored summary fails strict checking.
2. A targeted effect that violates a final forbid gets `forbidden effect`.
   Adding a grant cannot help.
3. Otherwise a targeted effect without a matching grant gets `missing grant`.
   Check whether the component should have that authority before granting it.

A misspelled resource can also produce `unknown resource`. Effect names
are open identifiers. `Delete` and `HardDelete` are different. A bare
effect such as `Notify` has no target and skips grant and forbid checks.
Always name the resource when an operation acts on one.
