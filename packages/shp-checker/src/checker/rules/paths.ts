// Repository paths the model names. Every source, evidence, observed, and
// enforced_by path the model cites must name a file in the repository, and
// every implementation `paths` glob and binding `when_changed` or
// `require_changed` glob must match at least one. Attestation sources are not
// checked, since attesting a deletion names a removed file. A function's
// `source` must also lie within the paths of its own component's
// implementations. The checker never reads the filesystem; callers pass the
// repository's file list, just as they pass the changed files.
import type { Model, Provenance, SemanticDiagnostic } from "../model.ts";
import { splitQualifiedName } from "../display.ts";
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
 * Reports a function whose `source` matches none of the paths of its own
 * component's implementations, when that component has at least one
 * implementation (one that `conforms_to` it). A component's grants describe
 * the code in its implementation's paths, so a function filed under it from
 * another file could borrow a grant the code's real component lacks. The report
 * names the implementations of other components whose paths match the file,
 * the code the function most likely belongs to. Components without an
 * implementation, and generated functions, are not checked.
 */
export function checkFunctionImplementations(model: Model, repoRoot: string): SemanticDiagnostic[] {
  const governing = model.implementations
    .filter(
      (implementation) => implementation.conformsTo !== undefined && implementation.paths.length > 0
    )
    .toSorted((left, right) => compareCodepointStrings(left.name, right.name))
    .map((implementation) => {
      const globs = implementation.paths.map((entry) => normalizeRepoPath(entry.glob, repoRoot));
      const matchers = globs.map((glob) => globMatcher(glob));
      return {
        implementation,
        globs,
        matches: (path: string) => matchers.some((matches) => matches(path))
      };
    });
  const diagnostics: SemanticDiagnostic[] = [];
  for (const component of model.components.values()) {
    const own = governing.filter(
      ({ implementation }) => implementation.conformsTo === component.name
    );
    if (own.length === 0) {
      continue;
    }
    for (const fn of component.functions.values()) {
      if (fn.source === undefined || fn.generatedAstCandidate) {
        continue;
      }
      const source = normalizeRepoPath(normalizeShapeSourcePath(fn.source.path), repoRoot);
      if (own.some(({ matches }) => matches(source))) {
        continue;
      }
      // Generated AST implementations mirror every source file, so they say
      // nothing about which authored component owns it.
      const others = governing.filter(
        ({ implementation, matches }) =>
          implementation.conformsTo !== component.name &&
          !isGeneratedAstName(implementation.name, model) &&
          matches(source)
      );
      diagnostics.push({
        kind: "function_outside_implementation",
        component: component.name,
        functionName: fn.name,
        source,
        implementations: own.map(({ implementation, globs }) => ({
          name: implementation.name,
          globs
        })),
        otherImplementations: others.map(({ implementation }) => ({
          name: implementation.name,
          component: implementation.conformsTo ?? ""
        })),
        filePath: fn.provenance.filePath,
        causedBy: [
          describeProvenance(fn.provenance),
          ...own.map(({ implementation }) => describeProvenance(implementation.provenance))
        ]
      });
    }
  }
  return diagnostics;
}

export function isGeneratedAstName(name: string, model: Model): boolean {
  const { moduleName } = splitQualifiedName(name);
  return moduleName !== undefined && model.modules.get(moduleName)?.generatedAst === true;
}
