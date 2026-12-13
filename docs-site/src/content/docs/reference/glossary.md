---
title: Glossary
description: Look up Shape terms and follow each term to a worked example or reference.
---

| Term | Meaning |
| --- | --- |
| [Attestation](/shapelang/guides/keep-model-current/) | A reason why one changed file needs no model or docs update. An attestation cannot satisfy a guard. |
| [Base model](/shapelang/reference/cli/#base-model) | The earlier set of claims used for comparison. `--since` reads it from the common ancestor of two Git revisions. |
| [Binding](/shapelang/guides/keep-model-current/) | A requirement to change files together, such as an API and its guide. It can allow specific attestations. |
| [Candidate effect](/shapelang/guides/ast-drafts/) | A suggested operation found by a tool. It stays separate from the reviewed function summary. |
| [Change](/shapelang/concepts/design-memory/) | A `change` block adds, replaces or removes declarations in the loaded model. This differs from a Git diff. |
| [Checker](/shapelang/reference/cli/) | The code that checks a model and reports contradictions and unmet obligations. Run it with `shp check`. |
| [Claim](/shapelang/) | A statement about the software, such as “the editor appends revisions”. A reviewer checks it against the code. |
| [Complete effects](/shapelang/concepts/effect-model/) | `effects complete` says the list covers everything the function does. An empty block claims no effects. |
| [Component](/shapelang/concepts/effect-model/) | A named part of the system. It groups functions, records ownership and grants permissions. |
| [Context type](/shapelang/concepts/design-memory/) | The kind of explanation needed for a target, such as `InlineRationale<fn Editor.merge>`. |
| [Coverage](/shapelang/guides/keep-model-current/) | A check that a change to a governed file has a current model update or an allowed attestation. |
| [Current](/shapelang/guides/keep-model-current/) | Belonging to this change. A citation counts in a changed authored file. With a base, an attestation must also be new. |
| [Decision edit](/shapelang/reference/cli/) | A change to a recorded protection that needs review even if nothing breaks it today. |
| [Decision line](/shapelang/reference/diagnostics/) | The part of a diagnostic that quotes a decision and names its owner when available. |
| [Design memory](/shapelang/concepts/design-memory/) | Records of why the software works this way, what must survive an edit and who reviewed it. |
| [Diagnostic](/shapelang/reference/diagnostics/) | An error or warning explaining a problem and identifying the declarations or files involved. |
| [Domain pack](/shapelang/guides/domain-packs/) | Shared Shape modules copied into a project, usually under `shape/vendor/`. |
| [Effect](/shapelang/concepts/effect-model/) | An operation such as `Append<Revision>`. Naming a target lets Shape check grants and prohibitions. |
| [Evidence](/shapelang/concepts/effect-model/) | A citation supporting a claim or review. For an effect, point to the code that performs it. |
| [Final forbid](/shapelang/concepts/effect-model/) | A prohibition that takes precedence over every grant. For example, `AppendOnly` forbids `HardDelete`. |
| [Governed path](/shapelang/guides/keep-model-current/) | A path outside the Shape files that matches an implementation requiring `shape_update`. |
| [Grant](/shapelang/concepts/effect-model/) | A component's permission to perform one operation on one resource. Ownership alone gives no permission. |
| [Guard](/shapelang/concepts/design-memory/) | A requirement to review a decision when its target, the guarded code or an enforcing test changes. |
| [Hypercycle](/shapelang/concepts/relations/) | A sequence of directed steps that returns to its starting point. |
| [Hyperedge](/shapelang/concepts/relations/) | One relation connecting any number of endpoints. A three-party handoff can be one edge. |
| [Hypergraph](/shapelang/concepts/relations/) | The network of components and resources connected by relations. Each relation can join more than two endpoints. |
| [Implementation](/shapelang/guides/keep-model-current/) | A mapping from file patterns to code, optionally naming a component and requiring coverage. |
| [Incidence](/shapelang/concepts/relations/) | One endpoint's participation in a relation. A relation with three endpoints has three incidences. |
| [Memory](/shapelang/concepts/design-memory/) | A `memory` record of a constraint or observation, including what remains uncertain. |
| [Module](/shapelang/guides/domain-packs/) | A namespace for declarations. `history::Store` names `Store` in the `history` module. |
| [Prelude](/shapelang/concepts/effect-model/) | The built-in names and protections available without imports, including `AppendOnly`. |
| [Rationale](/shapelang/concepts/design-memory/) | A `rationale` that explains a deliberate choice about a function, resource or other named target. |
| [Recorded decision](/shapelang/reference/cli/) | A requirement the code must preserve. Consult its owner before changing it. |
| [Reevaluation](/shapelang/concepts/design-memory/) | A review of a named decision, with a conclusion, evidence, reviewer and date. A guard can require one. |
| [RefactorConstraint](/shapelang/concepts/design-memory/) | The type of memory required by `RefactorSensitive`. It records what must survive a rewrite. |
| [Relation](/shapelang/concepts/relations/) | A named link between components or resources, declared outside a component. |
| [Relation kind](/shapelang/concepts/relations/) | The meaning of a link. Built-in kinds such as `calls` also tell Shape how to follow it. |
| [Required description](/shapelang/concepts/design-memory/) | Nonblank text describing a function. Either `RequiresDescription` or `description required` makes it mandatory. |
| [Resource](/shapelang/concepts/effect-model/) | Something the system uses or protects, such as a table, stream, endpoint or document. |
| [Rule](/shapelang/concepts/relations/) | A constraint on effects, providers, paths or cycles. |
| [Rule loosening](/shapelang/reference/cli/) | An edit that hides an error. Shape shows the error that would appear under the earlier protection. |
| [Shape model](/shapelang/reference/cli/) | All the `.shape` files checked together. By default Shape reads them under `shape/`. |
| [Shape trait](/shapelang/concepts/design-memory/) | A trait that requires an explanation or description on the target, such as `PreserveInline`. |
| [Shape update](/shapelang/guides/keep-model-current/) | An edit to the authored model. For coverage, a changed Shape file must cite the exact changed source path. |
| [Source observation](/shapelang/guides/analyzer/#gate) | A recognised operation, call or route in changed code. It can expose a violation without adding a claim. |
| [Source ref](/shapelang/concepts/effect-model/) | A pointer such as `ts("src/editor.ts#merge")`. Use a stable symbol or just the file. |
| [Trait](/shapelang/concepts/effect-model/) | A reusable property attached to a declaration. It can forbid effects on a resource or require context. |
| [Unknown effects](/shapelang/concepts/effect-model/) | `effects unknown` marks unfinished analysis. Strict checks reject it in authored files. |
| [Witness](/shapelang/concepts/relations/#witnesses) | An example path or cycle that breaks a graph rule. Follow its steps to find the dependency. |
