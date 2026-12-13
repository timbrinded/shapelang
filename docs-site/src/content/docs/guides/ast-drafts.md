---
title: Generate Drafts from Source
description: Generate a map of the code, then pin a reviewed effect to the exact function you read.
---

Use `shp ast` to answer “Where is this implemented?” Read the function
before you answer “What does it do?” A generated function starts with
`effects unknown`. An authored claim can record your answer and ask for
another review if that function changes.

## A generated draft

In a new repository, save this as `src/history/log.rs`.

```rust
pub struct RevisionRecord {
    pub text: String,
}

pub struct RevisionLog {
    rows: Vec<RevisionRecord>,
}

impl RevisionLog {
    pub fn append_revision(&mut self, revision: RevisionRecord) {
        self.rows.push(revision);
    }
}
```

From the repository root, preview the draft on stdout.

```bash
shp ast source src/history/log.rs
```

Look for `RevisionLog.append_revision`. Its source reference names the
method, so inserting a line above it won't break the link. The generator
also suggests `Append<RevisionRecord>`. Here the call to `self.rows.push`
supports that reading. A method with the same name could instead replace
the whole vector.

## What a draft contains

| Generated item | What it tells you |
| --- | --- |
| Component | A type has methods or state such as a store, queue or client. Free functions go in a file component. |
| Resource | A data-like name such as `RevisionRecord`, `Event` or `Payload` suggests a thing the program acts on. |
| Function | A symbol or file reference points to the code. Effects remain unknown. |
| `calls` | The parser could follow a call through a typed field on the receiver to another generated component. |
| Implementation | The file contributes code to the component. It has no `on_change` requirement. |
| AST anchor | A resource with `storage ast.anchor("path#symbol")` identifies a piece of syntax. A `generated_from` relation connects the declaration to it. |
| Effect candidate | A keyword and a resource suggest an operation. Shape checks the names and fingerprint, but a candidate never becomes a grant or declared effect. |

These are heuristics. For example, a name containing `save` may suggest
`Append` even when the function updates an existing row. Treat `confidence low`
as a pointer to what to read.

## Commit generated context

```bash
shp ast source --out-dir shape/generated/ast src/history/log.rs
shp ast source --out-dir shape/generated/ast --check src/history/log.rs
shp check
```

Commit `shape/generated/ast/src/history/log.shape` and
`shape/generated/ast/manifest.json`. Use the second and third commands in
CI. **Pass the full source list every time.** Regeneration removes outputs
for omitted files. The manifest records which files the generator owns.

`--check` writes nothing. It reports stale, missing or surplus output and
fails if it cannot read the tree. An extra `.shape` file there which
declares `shape.generated.ast` or a child module also fails. Regeneration
removes those extra generated modules. Keep authored files elsewhere.

### Generated modules

The workspace root is Git's top level or, outside Git, the current
directory. Paths outside it are rejected. Each source path below it
becomes a module suffix. Here, `src/history/log.rs` gives
`shape.generated.ast.src.history.log`. Punctuation inside a segment
becomes `_`. When two module names collide, the later path receives a
stable hash suffix. Two files that would both write `log.shape`, such as
`log.ts` and `log.tsx`, fail before writing.

The directory `shape/generated/ast/` has a specific meaning to `shp check`.
It permits unknown effects on generated functions. They cannot satisfy
coverage. The language server applies the same boundary in each workspace.
Rules, decisions,
changes, attestations, traits with members and implementations with
`on_change` belong in authored files. Shape rejects an
[invalid generated declaration](/shapelang/reference/diagnostics/#error-invalid-generated-declaration)
even if someone changes the module name.

## Promote and pin reviewed claims

Read `append_revision`. It pushes the supplied record onto the end of
`rows`. Put that reviewed effect in `shape/history.shape`. Copy the
fingerprint from the **method** anchor in the generated file.

```shape
module history

import shape.generated.ast.src.history.log

resource RevisionRecord : AppendOnly

component RevisionLog {
  owns RevisionRecord
  grants Append<RevisionRecord>
  fn append_revision
    source rust("src/history/log.rs#RevisionLog.append_revision")
    effects complete {
      Append<RevisionRecord>
        evidence rust("src/history/log.rs#RevisionLog.append_revision")
    }
}

relation RevisionLogAppendRevisionReviewedFromAst {
  kind generated_from
  connects RevisionLog -> shape.generated.ast.src.history.log::RevisionLogAppendRevisionAstAnchor
  roles { RevisionLog as reviewed, shape.generated.ast.src.history.log::RevisionLogAppendRevisionAstAnchor as syntax }
  expects shape.generated.ast.src.history.log::RevisionLogAppendRevisionAstAnchor fingerprint ast.semantic_subtree_v1("sha256:8ae42c371e504e9a738afeab663991bd58897e3caed7688a3885321ce1b40e09")
  summary "The reviewed method appends one record to the revision log."
}
```

Run `shp check`. The local `RevisionRecord` and `RevisionLog` take
precedence over imports. The qualified name on the relation reaches the
generated anchor.

Now try adding `self.rows.clear()` before the push. Regenerate the draft
and run the check again. The method pin is stale. The code discards
history, so copying the new hash would approve a false claim. Remove the
clear and regenerate to restore the promise.

| What changed? | What to review |
| --- | --- |
| Spaces, comments or line positions | The fingerprint normally stays the same. |
| An operator, literal, identifier or body | Compare the method with the claim. Update a pin only after that review. |
| A signature | Check the type pin too. It includes nested method signatures but omits their bodies. |
| A rename or removal | Look for `unknown relation_endpoint`. Follow the replacement or retire the obsolete claim. |

A pin compares the authored hash with the generated anchor. The
`ast source --check` step is what keeps that anchor tied to current code.

## Adapters and the raw layer

Source parsing uses bundled Tree-sitter grammars for TypeScript, TSX,
JavaScript, JSX, Rust, Go, Python and Swift. The release includes native
parsers for glibc Linux x64 and ARM64, macOS ARM64 and Windows x64.
Generation needs no download. On musl Linux the native parser reports
`unsupported_tree_sitter_platform`.

Already have a parser? Save a tree like this in `ast.json` and run
`shp ast json --module generated.history ast.json`.

```json
{
  "language": "rust",
  "files": [{
    "path": "src/history/log.rs",
    "root": "root",
    "nodes": [
      { "id": "root", "kind": "source_file", "children": ["log"] },
      {
        "id": "log",
        "kind": "struct_item",
        "attributes": { "name": "RevisionLog" },
        "text": "struct RevisionLog { repo: RevisionRepo }"
      }
    ]
  }]
}
```

Each file needs one rooted tree. Assign unique node IDs. Every other node
must be reachable through exactly one parent. Use Tree-sitter kinds and
supply names in `attributes.name`, a name or identifier child, or `text`.
Attributes must be scalar. `children` accepts IDs or objects with `id`
and `field`. A file's language overrides the top-level language. The
extension is the fallback.

For parser debugging use `--include-ast-layer` to include every node and
`ast_child` relation on stdout, or `--raw-out PATH` to keep them in a
separate file. Neither combines with `--out-dir`.

## Missing token evidence

The fingerprint hashes syntax and token text. An adapter that omits both
node text and child tokens can cause `missing_fingerprint_tokens`.
Generation still succeeds but omits the fingerprint, its expectation and
any candidate that needs that pin. Supply the tokens before relying on it.

## Swift notes

A Swift draft groups same-file extensions with their type and retains
separate anchors. It includes actors, protocols, initializers, subscripts,
requirements and computed properties such as SwiftUI's `body`. Nested
types use qualified names. Function references include labels, types and
effects, for example `RevisionLog.save(_:Revision) async throws`.
Ambiguous signatures fall back to the file with a warning.

The parser does not run Xcode, expand macros, select `#if` branches,
resolve dispatch or merge types across files. Swift functions keep
unknown effects and have no inferred calls or effect candidates.
