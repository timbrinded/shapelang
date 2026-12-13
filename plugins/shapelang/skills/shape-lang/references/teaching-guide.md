# Teach one decision

Start with the user's risk. Ask what change would violate it, then show one
small model and change one fact. Use a temporary directory outside the
project's model root. Run the commands before quoting output.

```shape
module history

resource Revision : AppendOnly

component Log {
  owns Revision
  grants Append<Revision>
  fn save
    effects complete { Append<Revision> }
}
```

Save as `history.shape`. Run `shp check history.shape` and
`shp explain Revision history.shape`. Change both occurrences of `Append<Revision>`
to `HardDelete<Revision>`. Run the check again. A grant can permit an action
only within the resource's final limits. Revert the attempted deletion.

Match the next question to one exercise.

- **What if I don't know?** Use `effects unknown`. Compare a draft check
  with a strict check. Identify the code needed to settle it.
- **Who depends on this?** Inspect `shp graph show Component`. Read all kinds
  before following the path the rule traverses.
- **Why preserve it?** Trace a decision from `shp decisions` on a real file
  to the memory, evidence and owner. Contrast a guard with a final forbid.
- **Will CI catch a source edit?** Run `shp check --since REF` with a real
  base. Explain the scope of changed files, source checks and current
  attestations. Show one limit, such as a dynamically computed target.

Close with the command the reader can repeat, what it establishes and what
still needs source review. Keep the example separate from project claims.
