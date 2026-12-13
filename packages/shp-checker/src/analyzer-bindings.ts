import { extname } from "node:path";
import type { CallExpression, Expression, Identifier } from "typescript";

export type SourceRelationHint = {
  sourcePath: string;
  line: number;
  sourceAnchor?: string;
} & ({ kind: "calls"; specifier: string; imported: string } | { kind: "provides"; route: string });

export type SourceBindings = {
  /** First argument's UTF-16 offset in the original text -> unambiguous string value. */
  constantArguments: Map<number, string>;
  relations: SourceRelationHint[];
  /** First line that prevented binding, so the CLI can report the gap. */
  syntaxErrorLine?: number;
};

/**
 * Resolve bindings in one changed JS/TS file. A memory-only host keeps the compiler
 * from opening imports, configuration or libraries. Ask for the symbol at the use
 * site so a shadowing parameter or local declaration cannot borrow an outer value.
 */
export function analyzeSourceBindings(sourcePath: string, source: string): SourceBindings {
  // Keep the compiler out of the startup path for commands that never inspect source.
  const ts: typeof import("typescript") = require("typescript");
  const fileName = "/source" + (extname(sourcePath).toLowerCase() || ".ts");
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.Latest, true);
  const program = ts.createProgram(
    [fileName],
    {
      target: ts.ScriptTarget.Latest,
      allowJs: true,
      noLib: true,
      noResolve: true,
      types: []
    },
    {
      getSourceFile: (path) => (path === fileName ? file : undefined),
      getDefaultLibFileName: () => "",
      getCurrentDirectory: () => "/",
      getCanonicalFileName: (path) => path,
      getNewLine: () => "\n",
      useCaseSensitiveFileNames: () => true,
      fileExists: (path) => path === fileName,
      readFile: (path) => (path === fileName ? source : undefined),
      writeFile() {}
    }
  );
  const result: SourceBindings = { constantArguments: new Map(), relations: [] };
  const [syntaxError] = program.getSyntacticDiagnostics(file);
  if (syntaxError) {
    result.syntaxErrorLine = file.getLineAndCharacterOfPosition(syntaxError.start ?? 0).line + 1;
    return result;
  }
  const checker = program.getTypeChecker();

  function binding(id: Identifier) {
    const declarations = checker.getSymbolAtLocation(id)?.declarations;
    return declarations?.length === 1 ? declarations[0] : undefined;
  }

  function resolveConstant(expression: Expression): Expression {
    // Each step moves to an earlier declaration. Never evaluate an initializer.
    let value = expression;
    while (true) {
      if (
        ts.isAsExpression(value) ||
        ts.isNonNullExpression(value) ||
        ts.isTypeAssertionExpression(value) ||
        ts.isParenthesizedExpression(value) ||
        ts.isSatisfiesExpression(value)
      ) {
        value = value.expression;
        continue;
      }
      if (!ts.isIdentifier(value)) return value;
      const decl = binding(value);
      if (
        !decl ||
        !ts.isVariableDeclaration(decl) ||
        !ts.isVariableDeclarationList(decl.parent) ||
        !(decl.parent.flags & ts.NodeFlags.Const) ||
        !decl.initializer ||
        decl.end > value.getStart(file)
      )
        return value;
      value = decl.initializer;
    }
  }

  function relativeImport(callee: Expression) {
    const member = ts.isPropertyAccessExpression(callee) ? callee : undefined;
    const identifier = member?.expression ?? callee;
    if (!ts.isIdentifier(identifier)) return undefined;
    const decl = binding(identifier);
    if (!decl) return undefined;
    const named = !member && ts.isImportSpecifier(decl) && !decl.isTypeOnly ? decl : undefined;
    const namespace = member && ts.isNamespaceImport(decl) ? decl : undefined;
    const clause = named?.parent.parent ?? namespace?.parent;
    const imported = named ? (named.propertyName ?? named.name).text : member?.name.text;
    if (!imported || !clause || clause.isTypeOnly || !ts.isImportDeclaration(clause.parent))
      return undefined;
    const from = clause.parent.moduleSpecifier;
    if (!ts.isStringLiteral(from) || !/^\.{1,2}\//.test(from.text)) return undefined;
    return { specifier: from.text, imported };
  }

  function registersRoute(callee: Expression, imported?: string): boolean {
    if (imported === "registerRoute") return true;
    if (ts.isIdentifier(callee)) {
      if (callee.text !== "registerRoute" || imported) return false;
      const decl = binding(callee);
      // A local variable or parameter that shadows the helper is not an import.
      return (
        !decl ||
        ts.isFunctionDeclaration(decl) ||
        (ts.isImportSpecifier(decl) &&
          !decl.isTypeOnly &&
          !decl.parent.parent.isTypeOnly &&
          (decl.propertyName ?? decl.name).text === "registerRoute")
      );
    }
    return (
      !imported &&
      ts.isPropertyAccessExpression(callee) &&
      ts.isIdentifier(callee.expression) &&
      /^(?:app|router|server|fastify)$/.test(callee.expression.text) &&
      /^(?:get|post|put|patch|delete|options|head|all)$/.test(callee.name.text)
    );
  }

  function recordCall(call: CallExpression, sourceAnchor?: string): void {
    const callee = resolveConstant(call.expression);
    const imported = relativeImport(callee);
    const line = file.getLineAndCharacterOfPosition(call.getStart(file)).line + 1;
    const site = { sourcePath, line, sourceAnchor };
    if (imported) result.relations.push({ kind: "calls", ...site, ...imported });

    const argument = call.arguments[0];
    if (!argument) return;
    const value = resolveConstant(argument);
    if (!ts.isStringLiteralLike(value)) return;
    const target = value.text;
    if (value !== argument) result.constantArguments.set(argument.getStart(file), target);
    if (!target.startsWith("/") || call.arguments.length < 2) return;
    if (registersRoute(callee, imported?.imported))
      result.relations.push({ kind: "provides", ...site, route: target });
  }

  function visit(node: import("typescript").Node, sourceAnchor?: string): void {
    if (ts.isFunctionLike(node)) {
      const name = ts.getNameOfDeclaration(node);
      if (name && ts.isIdentifier(name)) sourceAnchor = name.text;
    }
    if (ts.isCallExpression(node)) recordCall(node, sourceAnchor);
    ts.forEachChild(node, (child) => visit(child, sourceAnchor));
  }
  visit(file);
  return result;
}
