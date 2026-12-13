import { posix } from "node:path";
import type { SourceRelationHint } from "../../analyzer-bindings.ts";
import { parseSourceReference } from "../../analyzer-shape.ts";
import { compareCodepointStrings } from "../../shape-strings.ts";
import { globMatcher, normalizeRepoPath } from "../globs.ts";
import type { Model } from "../model.ts";
import { isGeneratedAstName } from "./paths.ts";
import { TEST_PATH } from "./source-effects.ts";

/**
 * The graph used by the path, cycle and provider checks only. An observed call
 * never creates a declaration, a grant, a coverage claim or a saved graph edge.
 * A named import must be called and have an unambiguous authored file#symbol.
 */
export function withSourceRelations(
  model: Model,
  hints: readonly SourceRelationHint[] | undefined,
  repoRoot: string
): Model {
  if (!hints?.length) return model;
  const owners = new Map<string, Set<string>>();
  const addOwner = (key: string, component: string) => {
    const current = owners.get(key) ?? new Set<string>();
    current.add(component);
    owners.set(key, current);
  };
  for (const component of model.components.values()) {
    if (component.generatedAstCandidate) continue;
    for (const fn of component.functions.values()) {
      if (!fn.source || fn.generatedAstCandidate) continue;
      const { path, anchor } = parseSourceReference(fn.source.path);
      const file = normalizeRepoPath(path, repoRoot);
      addOwner(file, component.name);
      if (anchor) addOwner(`${file}#${anchor}`, component.name);
    }
  }
  const implementations = model.implementations
    .filter((impl) => impl.conformsTo && !isGeneratedAstName(impl.name, model))
    .map((impl) => ({
      component: impl.conformsTo,
      matches: impl.paths.map(({ glob }) => globMatcher(normalizeRepoPath(glob, repoRoot)))
    }));
  const routes = [...model.resources.values()].flatMap((resource) =>
    resource.generatedAstCandidate
      ? []
      : resource.storage
          .filter((storage) => storage.provider === "http.route" && storage.value.startsWith("/"))
          .map((storage) => ({ resource: resource.name, path: routePath(storage.value) }))
  );

  const edges = new Map(model.hypergraph.edges);
  const key = (kind: string, from: string, to: string) => JSON.stringify([kind, from, to]);
  const known = new Set<string>();
  for (const edge of edges.values()) {
    const [from, to] = edge.members;
    if (from && to && edge.members.length === 2)
      known.add(key(edge.kind, from.endpoint, to.endpoint));
  }

  const describe = (hint: SourceRelationHint) =>
    hint.kind === "calls"
      ? `calls ${hint.imported} from ${JSON.stringify(hint.specifier)}`
      : `registers HTTP route ${JSON.stringify(hint.route)}`;
  for (const hint of hints.toSorted(
    (a, b) =>
      compareCodepointStrings(a.sourcePath, b.sourcePath) ||
      a.line - b.line ||
      compareCodepointStrings(describe(a), describe(b))
  )) {
    const path = normalizeRepoPath(hint.sourcePath, repoRoot);
    if (TEST_PATH.test(path)) continue;
    const anchored = hint.sourceAnchor ? owners.get(`${path}#${hint.sourceAnchor}`) : undefined;
    const from = only(
      anchored ??
        owners.get(path) ??
        new Set(
          implementations.flatMap((impl) =>
            impl.component && impl.matches.some((matches) => matches(path)) ? [impl.component] : []
          )
        )
    );
    if (!from) continue;
    const targets =
      hint.kind === "calls"
        ? [importedComponent(path, hint.specifier, hint.imported, owners)]
        : routes
            .filter((route) => coversRoute(route.path, routePath(hint.route)))
            .map((route) => route.resource);
    for (const to of targets) {
      if (!to || from === to || known.has(key(hint.kind, from, to))) continue;
      known.add(key(hint.kind, from, to));
      const name = `${path}:${hint.line}`;
      edges.set(key(hint.kind, from, to), {
        name,
        kind: hint.kind,
        ordered: true,
        members: [
          { endpoint: from, index: 0 },
          { endpoint: to, index: 1 }
        ],
        fingerprintExpectations: [],
        provenance: { filePath: name, label: describe(hint) }
      });
    }
  }
  return { ...model, hypergraph: { ...model.hypergraph, edges } };
}

function only(names: ReadonlySet<string>): string | undefined {
  return names.size === 1 ? names.values().next().value : undefined;
}

const EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
function importedComponent(
  caller: string,
  specifier: string,
  imported: string,
  owners: ReadonlyMap<string, Set<string>>
): string | undefined {
  const path = posix.join(posix.dirname(caller), specifier);
  const candidates = [path];
  if (!EXTENSIONS.includes(posix.extname(path))) {
    for (const extension of EXTENSIONS)
      candidates.push(path + extension, posix.join(path, "index" + extension));
  } else if (/\.[cm]?js$/.test(path)) {
    // ESM projects often write a .js specifier for the corresponding .ts file.
    candidates.push(path.slice(0, -2) + "ts");
    if (path.endsWith(".js")) candidates.push(path.slice(0, -2) + "tsx");
  }
  return only(
    new Set(candidates.flatMap((file) => [...(owners.get(`${file}#${imported}`) ?? [])]))
  );
}

function routePath(path: string): string {
  return path.replace(/\/:[\w]+(?=\/|$)/g, "/:").replace(/\/+$/, "") || "/";
}

function coversRoute(root: string, path: string): boolean {
  return path === root || (root !== "/" && path.startsWith(root + "/"));
}
