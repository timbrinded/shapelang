# Classify each verified change

Compare the effective constraint before and after. Follow qualified names,
imports, changed declarations and the rest of the candidate model before
calling a deletion a removal. Record a replacement when found. An equivalent
move or stronger replacement needs no risk finding. Ordering can matter
inside a directed relation. Distinguish it from formatting.

## Impact

- **High** when the change removes a material boundary, enables destructive
  behaviour, opens a forbidden path, defeats a required review or claims
  unsupported completeness. Combine a lifted protection and the capability
  it enables into one finding.
- **Medium** for broader unused authority, weaker review enforcement,
  reduced certainty or loss of material evidence without direct removal.
- **Low** for neutral information changes. Omit noise.

Check these mechanisms before deciding.

| Area | What could be lost |
| --- | --- |
| Resource | A trait, final forbid, owner, real storage mapping or prelude protection. A second resource on protected storage and a protection moved to a function both deserve inspection. |
| Function | Duplicate or overwritten claims, a missing source, `unknown` replaced by unsupported empty completeness, or a second implementation borrowing grants across a file boundary. |
| Relation | A lost endpoint or traversal kind, weakened provider exception, new custom relation hiding a dependency, or a broken coordinated path. Inspect all incident kinds. Include effects when `provides` is traversed. |
| Review | Narrowed implementation or binding globs, removed `on_change`, guards, transforms, sensitivity, policy, test coupling or required descriptions. |
| Scope | A renamed or split rule, imported name shadow, vendored pack upgrade or changed name resolution. Removing an import alone leaves discovered policy active. |

## Support

**None** means no relevant decision evidence. **Generic** includes vague
reasons, stale attestations, unrelated evidence and an explanation written
by the same change, however detailed. For a loosened decision **specific**
requires its base owner's authorization and reason tied to the exact risk.
Find the owner in the base memory or rationale's `who` block. If absent,
ask the maintainers. Verify any linked reason in the repository's expected
location, such as the visible `## Rule loosening` section of a pull request.
A new owner asserted by the change cannot authorize the change retroactively.

Check each attestation against the exact changed path and binding.
Compare every new or edited reevaluation to the original decision.
A new name or date cannot refresh an old summary. A summary that contradicts
or ignores the original property is suspicious even if the checker accepts it.
If the change also edits its `enforced_by` test, flag the need to verify that
the test still enforces the property. Do not claim to know its contents.

## Disposition

A weaker boundary with absent or generic support is **suspicious**. With
specific evidence it is **supported**. Equal or stronger protection is
**tightening**. Neutral observations are **informational**. Keep impact
unchanged when support improves. Recommend the smallest restoration or
equivalent constraint, a required review, or a question to the decision's
owner. A reevaluation never overrides a final forbid.
