# Shape skills

Codex and Claude Code read the same six skill directories. The plugin
manifests and the `shp` CLI ship together. Check the local CLI version
before relying on a change check.

| Task | Skill |
| --- | --- |
| Edit a claim, explain a diagnostic or find drift | `shape-lang` |
| Plan before coding | `shape-contract-preflight` |
| Review a model diff for weaker decisions | `shape-contract-guard` |
| Verify a bug in changed code | `shape-review` |
| Build a whole model from a clean commit, by explicit request | `shape-index` |
| Build and verify an offline map of authored claims | `unix-system-visualiser` |

Maintain each `SKILL.md` with its references and `agents/openai.yaml`.
Run `bun run skills:check` and the [repository checks](../../../CONTRIBUTING.md).
Instruction changes require fresh held-out evidence and the
[release review](../../../RELEASING.md).
