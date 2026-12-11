// Cited-path existence: every source, evidence, observed, and enforced_by path
// the model cites must name a file in the repository, and every implementation
// `paths` glob and binding `when_changed` or `require_changed` glob must match
// at least one. The
// checker never reads the filesystem; callers pass the repository's file list,
// just as they pass the changed files. Attestation sources are not checked,
// since attesting a deletion names a removed file.
import type { Model, Provenance, SemanticDiagnostic } from "../model.ts";
import { globMatcher, normalizeRepoPath } from "../globs.ts";
import { describeProvenance } from "../provenance.ts";
import { compareCodepointStrings, normalizeShapeSourcePath } from "../../shape-strings.ts";

export function checkCitedPaths(
  model: Model,
  repositoryFiles: readonly string[],
  repoRoot: string
): SemanticDiagnostic[] {
  const existing = new Set(repositoryFiles.map((file) => normalizeRepoPath(file, repoRoot)));
  const citations = new Map<string, Provenance[]>();
  const cite = (path: string, provenance: Provenance): void => {
    const normalized = normalizeRepoPath(normalizeShapeSourcePath(path), repoRoot);
    citations.set(normalized, [...(citations.get(normalized) ?? []), provenance]);
  };

  // Functions are read directly rather than through `shapeUpdatePaths`, which
  // leaves out generated AST functions because they never count for coverage.
  for (const component of model.components.values()) {
    for (const fn of component.functions.values()) {
      if (fn.source) {
        cite(fn.source.path, fn.provenance);
      }
      if (fn.effects.kind === "complete") {
        for (const entry of fn.effects.entries) {
          if (entry.evidence) {
            cite(entry.evidence.path, entry.provenance);
          }
        }
      }
    }
  }
  for (const candidate of model.candidateEffects.values()) {
    if (candidate.source) {
      cite(candidate.source.path, candidate.provenance);
    }
  }
  for (const context of [
    ...model.rationales.values(),
    ...model.memories.values(),
    ...model.reevaluations.values()
  ]) {
    for (const evidence of context.evidence) {
      cite(evidence.path, context.provenance);
    }
  }
  for (const memory of model.memories.values()) {
    for (const observed of memory.observed) {
      cite(observed.path, memory.provenance);
    }
  }
  for (const context of [...model.rationales.values(), ...model.memories.values()]) {
    for (const test of context.enforcedBy) {
      cite(test.path, context.provenance);
    }
  }

  return [...citations]
    .filter(([path]) => !existing.has(path))
    .map(([path, provenances]) => ({
      kind: "missing_cited_path",
      path,
      filePath: provenances[0]?.filePath,
      causedBy: [...new Set(provenances.map(describeProvenance))].toSorted(compareCodepointStrings)
    }));
}

/**
 * Reports each implementation `paths` glob and binding `when_changed` or
 * `require_changed` glob that matches no repository file. Such a glob governs
 * nothing, which is how a typo or a moved directory leaves code ungoverned
 * without any error. A `require_changed` typo can hide too: a binding is
 * satisfied when any one of its paths changes.
 */
export function checkUnmatchedPathGlobs(
  model: Model,
  repositoryFiles: readonly string[],
  repoRoot: string
): SemanticDiagnostic[] {
  const files = repositoryFiles.map((file) => normalizeRepoPath(file, repoRoot));
  const unmatched = (
    declarationKind: string,
    declaration: string,
    entries: readonly { glob: string; provenance: Provenance }[]
  ): SemanticDiagnostic[] =>
    entries.flatMap((entry) => {
      const glob = normalizeRepoPath(entry.glob, repoRoot);
      const matches = globMatcher(glob);
      return files.some(matches)
        ? []
        : [
            {
              kind: "unmatched_path_glob" as const,
              declarationKind,
              declaration,
              glob,
              filePath: entry.provenance.filePath,
              causedBy: [describeProvenance(entry.provenance)]
            }
          ];
    });
  return [
    ...model.implementations.flatMap((implementation) =>
      unmatched("implementation", implementation.name, implementation.paths)
    ),
    ...[...model.bindings.values()].flatMap((binding) =>
      unmatched("binding", binding.name, [...binding.whenChanged, ...binding.requireChanged])
    )
  ];
}

/**
 * Reports a function whose `source` no implementation of its own component
 * governs, when that component has at least one implementation (one that
 * `conforms_to` it). A component's grants describe the code in its
 * implementation's paths, so a function filed under it from another file could
 * borrow a grant the code's real component lacks. Components without an
 * implementation, and generated functions, are not checked.
 */
export function checkFunctionImplementations(model: Model, repoRoot: string): SemanticDiagnostic[] {
  const implementationsByComponent = new Map<string, Model["implementations"]>();
  for (const implementation of model.implementations) {
    if (implementation.conformsTo !== undefined && implementation.paths.length > 0) {
      implementationsByComponent.set(implementation.conformsTo, [
        ...(implementationsByComponent.get(implementation.conformsTo) ?? []),
        implementation
      ]);
    }
  }
  const diagnostics: SemanticDiagnostic[] = [];
  for (const component of model.components.values()) {
    const implementations = implementationsByComponent.get(component.name);
    if (implementations === undefined) {
      continue;
    }
    const matchers = implementations.flatMap((implementation) =>
      implementation.paths.map((entry) => globMatcher(normalizeRepoPath(entry.glob, repoRoot)))
    );
    for (const fn of component.functions.values()) {
      if (fn.source === undefined || fn.generatedAstCandidate) {
        continue;
      }
      const source = normalizeRepoPath(normalizeShapeSourcePath(fn.source.path), repoRoot);
      if (matchers.some((matches) => matches(source))) {
        continue;
      }
      const sorted = implementations.toSorted((left, right) =>
        compareCodepointStrings(left.name, right.name)
      );
      diagnostics.push({
        kind: "function_outside_implementation",
        component: component.name,
        functionName: fn.name,
        source,
        implementations: sorted.map((implementation) => ({
          name: implementation.name,
          globs: implementation.paths.map((entry) => normalizeRepoPath(entry.glob, repoRoot))
        })),
        filePath: fn.provenance.filePath,
        causedBy: [
          describeProvenance(fn.provenance),
          ...sorted.map((implementation) => describeProvenance(implementation.provenance))
        ]
      });
    }
  }
  return diagnostics;
}
