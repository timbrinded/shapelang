import { expect, test } from "bun:test";
import { analyzeSourceBindings, IncrementalShapeChecker } from "../index.ts";
import {
  checkSource,
  diagnosticKinds,
  expectOrderedFragments,
  lockedIntended,
  render,
  requireDiagnostic
} from "./harness.ts";

const guide = "docs-site/src/content/docs/guides/analyzer.md (Source relations)";
const contract = `module library

resource Manuscript
resource Book {
  storage http.route("/books/:id")
}
component Catalogue {
  fn index
    source ts("src/list.ts#index")
    effects complete {}
}
component Vault {
  grants Read<Manuscript>
  fn read
    source ts("src/storage/index.ts#readManuscript")
    effects complete { Read<Manuscript> }
}
implementation CatalogueRoutes {
  paths { "routes/**" "src/list.ts" }
  conforms_to Catalogue
}
rule OnlyVault {
  forbid provides Book except Vault
  forbid path Catalogue -> Manuscript over calls or provides
}
rationale Unpublished : DesignRationale<rule OnlyVault> {
  applies_to rule OnlyVault
  summary "Authors control unpublished books."
  who { owner Authors }
}
`;
const observe = (source: string, path = "src/list.ts") =>
  analyzeSourceBindings(path, source).relations;
const read = 'import { readManuscript as preview } from "./storage"';
const call = `${read};\nexport function index() {return preview();}`;

test(
  lockedIntended(
    "an invoked relative import completes a path with a declared effect, without changing authored facts",
    guide
  ),
  () => {
    const before = checkSource(contract, { includeFacts: true });
    const result = checkSource(contract, {
      includeFacts: true,
      sourceRelationHints: observe(call)
    });
    expect(before.ok).toBe(true);
    expect(result.facts).toEqual(before.facts);
    const diagnostic = requireDiagnostic(result, "forbidden_path");
    expect(diagnostic.steps).toMatchObject([
      {
        from: "library::Catalogue",
        to: "library::Vault",
        kind: "calls",
        relation: "src/list.ts:2"
      },
      { kind: "effect", effect: "Read<Manuscript>" }
    ]);
    expectOrderedFragments(render(result), [
      "Catalogue -> Vault -> Manuscript",
      "owner Authors",
      'src/list.ts:2: calls readManuscript from "./storage"'
    ]);
    for (const safe of [
      read,
      `${read}; function render(preview: () => void) { preview() }`,
      `${read}; const description = "preview()"; // preview()`,
      `${read}; client.preview()`,
      call.replace("readManuscript", "listBooks"),
      call.replace("./storage", "other-package"),
      call.replace("{ readManuscript", "type { readManuscript")
    ])
      expect(checkSource(contract, { sourceRelationHints: observe(safe) }).diagnostics).toEqual([]);
  }
);

test(
  lockedIntended(
    "a route belonging to another component includes subpaths, not unrelated paths or tests",
    guide
  ),
  () => {
    const register = 'const path = "/books/:isbn/cover" as const;\nrouter.get(path, show);';
    const result = checkSource(contract, {
      sourceRelationHints: observe(register, "routes/cover.ts")
    });
    const diagnostic = requireDiagnostic(result, "forbidden_provides");
    expect(diagnostic).toMatchObject({
      provider: "library::Catalogue",
      target: "library::Book",
      allowedComponent: "library::Vault",
      rule: "library::OnlyVault"
    });
    expect(diagnostic.causedBy[0]).toBe(
      'routes/cover.ts:2: registers HTTP route "/books/:isbn/cover"'
    );
    for (const safe of [
      observe(register, "routes/cover.test.ts"),
      observe(register, "src/storage/index.ts"),
      observe(register.replace("books/", "bookshelf/")),
      observe(register.replace("router.get", "client.get")),
      observe(register.replace('"/books/:isbn/cover"', "getPath()")),
      observe(register, "unknown.ts")
    ])
      expect(checkSource(contract, { sourceRelationHints: safe }).diagnostics).toEqual([]);
  }
);

test(
  lockedIntended(
    "observed edges compose across files, remain deterministic and do not duplicate authored routes",
    guide
  ),
  () => {
    const route = observe('registerRoute("/books/:id", serve);', "routes/subpage.js");
    const declared =
      contract +
      `
relation CatalogueProvidesBook {
  kind provides
  connects Catalogue -> Book
}
`;
    const baseline = checkSource(declared);
    expect(diagnosticKinds(baseline)).toEqual(["forbidden_provides"]);
    expect(checkSource(declared, { sourceRelationHints: route })).toEqual(baseline);
    const returnCall = observe(
      'import { index } from "../list.js"; index();',
      "src/storage/index.ts"
    );
    const cycle = contract + "\nrule NoLoops { forbid hypercycle over calls }\n";
    const observed = [...observe(call), ...returnCall];
    const result = checkSource(cycle, { sourceRelationHints: observed });
    const loop = requireDiagnostic(result, "forbidden_hypercycle");
    expect(loop.hyperedges.map((edge) => edge.name).sort()).toEqual([
      "src/list.ts:2",
      "src/storage/index.ts:1"
    ]);
    expect(checkSource(cycle, { sourceRelationHints: observed.toReversed() })).toEqual(result);
    expect(diagnosticKinds(checkSource(cycle, { sourceRelationHints: returnCall }))).toEqual([]);
  }
);

test(
  lockedIntended(
    "source-only changes invalidate cached diagnostics without mutating the lowered graph",
    guide
  ),
  () => {
    const checker = new IncrementalShapeChecker();
    const modules = [{ filePath: "shape/library.shape", source: contract }];
    const first = checker.check(modules, { sourceRelationHints: observe(call) });
    requireDiagnostic(first.result, "forbidden_path");
    const second = checker.check(modules, { sourceRelationHints: observe(read) });
    expect(second.invalidation).toMatchObject({
      diagnostics: "recomputed",
      derivedFacts: "reused"
    });
    expect(second.result.diagnostics).toEqual([]);
    expect(checker.check(modules, { sourceRelationHints: observe(call) }).result).toEqual(
      first.result
    );
  }
);

test(
  lockedIntended("namespace calls bind to an exported name, even with a .js specifier", guide),
  () => {
    const namespace = 'import * as vault from "./storage/index.js";\n';
    const invoke = "vault.readManuscript();";
    requireDiagnostic(
      checkSource(contract, { sourceRelationHints: observe(namespace + invoke) }),
      "forbidden_path"
    );
    const other = observe(namespace + "vault.listManuscripts()");
    expect(other).toMatchObject([{ kind: "calls", imported: "listManuscripts" }]);
    expect(checkSource(contract, { sourceRelationHints: other }).ok).toBe(true);
    for (const safe of [
      namespace + "function preview(vault: Storage) {" + invoke + "}",
      namespace.replace("import ", "import type ") + invoke,
      namespace + "const title = 'vault.readManuscript()'",
      namespace + "vault.readManuscript",
      namespace + "vault[key]()"
    ])
      expect(observe(safe)).toEqual([]);
  }
);

test(
  lockedIntended(
    "the route helper follows its import binding and literal aliases, while shadowing or malformed code supplies no edge",
    guide
  ),
  () => {
    const route = 'const root = "/books/:id"; const route = root as const;\n';
    const register = 'import { registerRoute as serve } from "./http"; serve(route, handler);';
    const hints = observe(route + register);
    requireDiagnostic(checkSource(contract, { sourceRelationHints: hints }), "forbidden_provides");
    for (const safe of [
      register
        .replace("registerRoute as serve", "fetch as registerRoute")
        .replace("serve(", "registerRoute("),
      "function page(registerRoute: Callback) { registerRoute(route, handler) }",
      register.replace("import {", "import type {"),
      'const page = "/books"; registerRoute(page + id, handler);',
      "registerRoute(route, handler); const bad = ;"
    ])
      expect(observe(route + safe).filter((hint) => hint.kind === "provides")).toEqual([]);
    expect(analyzeSourceBindings("handlers.ts", route + "function broken(").syntaxErrorLine).toBe(
      2
    );
  }
);

test(
  lockedIntended("ambiguous callers and duplicate export owners produce no invented path", guide),
  () => {
    for (const extra of [
      'component Mirror { fn index source ts("src/list.ts#index") effects complete {} }',
      'component Mirror { fn copy source ts("src/storage/index.ts#readManuscript") effects complete {} }',
      'component Mirror { fn copy source ts("src/storage.ts#readManuscript") effects complete {} }'
    ])
      expect(checkSource(contract + extra, { sourceRelationHints: observe(call) }).ok).toBe(true);
  }
);

test(
  lockedIntended("an authored function anchor identifies the caller in a shared file", guide),
  () => {
    const shared =
      contract + 'component Mirror { fn copy source ts("src/list.ts#copy") effects complete {} }';
    for (const declaration of [
      "export function index() { return preview() }",
      "export const index = () => preview()",
      "export const index = function () { return preview() }",
      "export function index() { return rows.map(() => preview()) }"
    ]) {
      const result = checkSource(shared, {
        sourceRelationHints: observe(read + ";\n" + declaration)
      });
      requireDiagnostic(result, "forbidden_path");
      expect(
        checkSource(shared, {
          sourceRelationHints: observe(read + ";\n" + declaration.replace("index", "copy"))
        }).ok
      ).toBe(true);
    }
    expect(checkSource(shared, { sourceRelationHints: observe(read + "; preview()") }).ok).toBe(
      true
    );
    expect(
      checkSource(shared, {
        sourceRelationHints: observe(read + "; function unknown() { preview() }")
      }).ok
    ).toBe(true);
  }
);

test(
  lockedIntended("static local aliases of direct imports are followed only when called", guide),
  () => {
    const prefix = read + "; const get = preview; const resolve = get;";
    requireDiagnostic(
      checkSource(contract, { sourceRelationHints: observe(prefix + " resolve()") }),
      "forbidden_path"
    );
    for (const code of [
      prefix,
      prefix + " let fn = resolve; fn();",
      prefix + " function run(resolve:Fn){resolve()}",
      prefix + " select(resolve)()"
    ]) {
      expect(checkSource(contract, { sourceRelationHints: observe(code) }).ok).toBe(true);
    }
  }
);

test(
  lockedIntended("evidence for repeated edges on one line is independent of input order", guide),
  () => {
    const two = observe(
      'router.get("/books/:id/cover", serve); router.get("/books/:id/notes", serve);'
    );
    const result = checkSource(contract, { sourceRelationHints: two });
    requireDiagnostic(result, "forbidden_provides");
    expect(checkSource(contract, { sourceRelationHints: two.toReversed() })).toEqual(result);
  }
);
