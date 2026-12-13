import { analyzeSourceBindings, type SourceBindings } from "./analyzer-bindings.ts";
import {
  isIdentifierPart,
  isIdentifierStart,
  literalAt,
  normalizeStaticTarget,
  readUnquotedIdentifier,
  scanLexicalRegions,
  skipTrivia,
  trimHorizontalWhitespace
} from "./analyzer-lexical.ts";
import {
  collectRollbackSpans,
  collectTypeScriptFunctionScopes,
  sourceAnchorAtOffset
} from "./analyzer-scopes.ts";
import { collectSqlRollbackSpans, scanDestructiveSql } from "./analyzer-sql.ts";
import type {
  AnalyzerEffect,
  AnalyzerHint,
  AnalyzerMatch,
  AnalyzerTargetIdentity,
  LexicalRegion,
  LexicalScan,
  LiteralRegion,
  SourceSpan
} from "./analyzer-types.ts";

export { compareAnalyzerHintsToShape, formatAnalyzerWarnings } from "./analyzer-shape.ts";
export type {
  AnalyzerHint,
  AnalyzerTargetIdentity,
  AnalyzerTargetSegment,
  AnalyzerWarning
} from "./analyzer-types.ts";

type LibraryTargetMode = "captured_model" | "identifier_argument" | "literal_argument";

const EFFECT_ORDER: Record<AnalyzerEffect, number> = {
  HardDelete: 0,
  Truncate: 1,
  DropStorage: 2
};

const LIBRARY_CALL_PATTERNS = [
  {
    effect: "HardDelete",
    pattern: /\.\s*deleteFrom\s*\(/g,
    targetMode: "literal_argument"
  },
  {
    effect: "HardDelete",
    pattern: /\b(?:prisma|tx)\s*\.\s*([A-Za-z_$][\w$]*)\s*\.\s*delete(?:Many)?\s*\(/g,
    targetMode: "captured_model"
  },
  {
    effect: "HardDelete",
    pattern: /\b(?:db|tx|trx)\s*\.\s*delete\s*\(/g,
    targetMode: "identifier_argument"
  },
  {
    effect: "Truncate",
    pattern: /\.truncate\s*\(/g,
    targetMode: "literal_argument"
  },
  {
    effect: "DropStorage",
    pattern: /\.dropTable\s*\(/g,
    targetMode: "literal_argument"
  }
] as const satisfies readonly {
  effect: AnalyzerEffect;
  pattern: RegExp;
  targetMode: LibraryTargetMode;
}[];

/**
 * Calls whose first argument is SQL text. The query sinks (`.query` and `.raw`
 * on any receiver) also take text that is not destructive SQL, so a hint comes
 * from them only when the text's first statement is a delete, truncate, or
 * table drop.
 */
const RAW_SQL_SINK_PATTERNS = [
  {
    pattern: /\b(?:db|tx|trx)\s*\.\s*executeQuery\b/g,
    allowsTaggedTemplate: false,
    requiresDestructiveFirstStatement: false
  },
  {
    pattern: /\b(?:prisma|tx|trx)\s*\.\s*\$executeRaw(?:Unsafe)?\b/g,
    allowsTaggedTemplate: true,
    requiresDestructiveFirstStatement: false
  },
  {
    pattern: /\b(?:db|tx|trx)\s*\.\s*execute\b/g,
    allowsTaggedTemplate: false,
    requiresDestructiveFirstStatement: false
  },
  {
    pattern: /\.\s*(?:query|raw)\b/g,
    allowsTaggedTemplate: false,
    requiresDestructiveFirstStatement: true
  }
] as const;

/** A `sql` template tag on its own, as in postgres.js, not a property such as `db.sql`. */
const SQL_TEMPLATE_TAG_PATTERN = /(?<![\w$.])sql\b/g;

export function analyzeSourceText(
  sourcePath: string,
  source: string,
  bindings?: SourceBindings
): AnalyzerHint[] {
  const isSqlFile = sourcePath.toLowerCase().endsWith(".sql");
  const lexical = scanLexicalRegions(source, isSqlFile ? "sql" : "typescript");
  const matches = isSqlFile
    ? collectSqlFileMatches(source, lexical)
    : collectTypeScriptMatches(
        source,
        lexical,
        () => (bindings ??= analyzeSourceBindings(sourcePath, source))
      );
  const functionScopes = isSqlFile ? [] : collectTypeScriptFunctionScopes(lexical.masked);
  const rollbackSpans = isSqlFile
    ? collectSqlRollbackSpans(sourcePath, source)
    : collectRollbackSpans(lexical.masked, functionScopes);
  const lineStarts = collectLineStarts(source);
  const hints: AnalyzerHint[] = [];
  const seen = new Set<string>();

  matches.sort(compareAnalyzerMatches);
  for (const match of matches) {
    const key = [
      match.effect,
      match.evidenceSpan.start,
      match.evidenceSpan.end,
      targetIdentityKey(match.targetIdentity),
      match.targetSpan?.start ?? ""
    ].join(":");
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    const hint: AnalyzerHint = {
      effect: match.effect,
      sourcePath,
      line: lineNumberAtOffset(lineStarts, match.lineOffset),
      evidence: source.slice(match.evidenceSpan.start, match.evidenceSpan.end)
    };
    if (match.target !== undefined) {
      hint.target = match.target;
    }
    if (match.targetIdentity !== undefined) {
      hint.targetIdentity = match.targetIdentity;
    }
    const sourceAnchor = sourceAnchorAtOffset(functionScopes, match.span.start);
    if (sourceAnchor !== undefined) {
      hint.sourceAnchor = sourceAnchor;
    }
    if (
      rollbackSpans.some((span) => span.start <= match.span.start && match.span.start < span.end)
    ) {
      hint.rollback = true;
    }
    hints.push(hint);
  }

  return hints;
}

function collectSqlFileMatches(source: string, lexical: LexicalScan): AnalyzerMatch[] {
  return scanDestructiveSql(source, lexical).map((match) => ({
    effect: match.effect,
    span: match.span,
    evidenceSpan: match.statementSpan,
    lineOffset: match.span.start,
    ...(match.target === undefined ? {} : { target: match.target }),
    ...(match.targetIdentity === undefined ? {} : { targetIdentity: match.targetIdentity }),
    ...(match.targetSpan === undefined ? {} : { targetSpan: match.targetSpan })
  }));
}

function collectTypeScriptMatches(
  source: string,
  lexical: LexicalScan,
  bindings: () => SourceBindings
): AnalyzerMatch[] {
  return [
    ...collectLibraryCallMatches(source, lexical, bindings),
    ...collectRawSqlMatches(source, lexical, bindings)
  ];
}

function collectLibraryCallMatches(
  source: string,
  lexical: LexicalScan,
  bindings: () => SourceBindings
): AnalyzerMatch[] {
  const matches: AnalyzerMatch[] = [];

  for (const definition of LIBRARY_CALL_PATTERNS) {
    const pattern = new RegExp(definition.pattern.source, definition.pattern.flags);
    for (const match of lexical.masked.matchAll(pattern)) {
      const start = match.index;
      const end = start + match[0].length;
      const evidenceSpan = callEvidenceSpan(source, start, end);
      const target =
        definition.targetMode === "captured_model"
          ? normalizeStaticTarget(match[1])
          : readDirectLibraryTarget(source, lexical, end, definition.targetMode, bindings);
      matches.push({
        effect: definition.effect,
        span: { start, end },
        evidenceSpan,
        lineOffset: evidenceSpan.start,
        ...(target === undefined
          ? {}
          : {
              target,
              targetIdentity: {
                kind: "orm",
                value: target
              }
            })
      });
    }
  }

  return matches;
}

function readDirectLibraryTarget(
  source: string,
  lexical: LexicalScan,
  argumentStart: number,
  mode: Exclude<LibraryTargetMode, "captured_model">,
  bindings: () => SourceBindings
): string | undefined {
  const cursor = skipTrivia(source, lexical.regionsByStart, argumentStart);
  const literal = literalAt(lexical.regionsByStart, cursor);

  if (mode === "literal_argument") {
    if (!literal || !isDirectArgumentBoundary(source, lexical.regionsByStart, literal.span.end)) {
      return normalizeStaticTarget(bindings().constantArguments.get(cursor));
    }
    if (
      !literal.closed ||
      !literal.static ||
      literal.literalKind === "quoted_identifier" ||
      literal.literalKind === "dollar"
    ) {
      return undefined;
    }
    const value = source.slice(literal.contentSpan.start, literal.contentSpan.end);
    if (value.includes("\\")) {
      return undefined;
    }
    return normalizeStaticTarget(value);
  }

  const identifier = readUnquotedIdentifier(lexical.masked, cursor);
  if (!identifier || !isDirectArgumentBoundary(source, lexical.regionsByStart, identifier.end)) {
    return undefined;
  }
  return normalizeStaticTarget(identifier.value);
}

function isDirectArgumentBoundary(
  source: string,
  regionsByStart: Map<number, LexicalRegion>,
  start: number
): boolean {
  const cursor = skipTrivia(source, regionsByStart, start);
  return source[cursor] === ")" || source[cursor] === ",";
}

function collectRawSqlMatches(
  source: string,
  lexical: LexicalScan,
  bindings: () => SourceBindings
): AnalyzerMatch[] {
  const matches: AnalyzerMatch[] = [];
  const scannedLiteralStarts = new Set<number>();

  for (const sink of RAW_SQL_SINK_PATTERNS) {
    const pattern = new RegExp(sink.pattern.source, sink.pattern.flags);
    for (const match of lexical.masked.matchAll(pattern)) {
      const sinkStart = match.index;
      const sinkEnd = sinkStart + match[0].length;
      const literal = findDirectRawSqlLiteral(source, lexical, sinkEnd, sink.allowsTaggedTemplate);
      if (!literal) {
        // A constant is only an operation where it reaches a supported SQL sink.
        // Use the call site for function attribution, rollback detection and evidence.
        const open = skipTrivia(source, lexical.regionsByStart, sinkEnd);
        if (source[open] !== "(") continue;
        const argument = skipTrivia(source, lexical.regionsByStart, open + 1);
        const sql = bindings().constantArguments.get(argument);
        if (sql === undefined) continue;
        const evidenceSpan = callEvidenceSpan(source, sinkStart, argument);
        for (const { effect, target, targetIdentity } of embeddedSqlMatches(
          sql,
          sink.requiresDestructiveFirstStatement
        )) {
          matches.push({
            effect,
            target,
            targetIdentity,
            span: { start: sinkStart, end: sinkEnd },
            evidenceSpan,
            lineOffset: sinkStart
          });
        }
        continue;
      }
      scannedLiteralStarts.add(literal.span.start);
      matches.push(
        ...rawSqlLiteralMatches(
          source,
          literal,
          callEvidenceSpan(source, sinkStart, literal.span.end),
          sink.requiresDestructiveFirstStatement
        )
      );
    }
  }

  const tagPattern = new RegExp(SQL_TEMPLATE_TAG_PATTERN.source, SQL_TEMPLATE_TAG_PATTERN.flags);
  for (const match of lexical.masked.matchAll(tagPattern)) {
    const tagStart = match.index;
    const cursor = skipTrivia(source, lexical.regionsByStart, tagStart + match[0].length);
    const literal = literalAt(lexical.regionsByStart, cursor);
    if (
      literal?.literalKind !== "template" ||
      !isUsableRawSqlLiteral(literal) ||
      scannedLiteralStarts.has(literal.span.start)
    ) {
      continue;
    }
    matches.push(
      ...rawSqlLiteralMatches(
        source,
        literal,
        callEvidenceSpan(source, tagStart, literal.span.end),
        true
      )
    );
  }

  return matches;
}

function rawSqlLiteralMatches(
  source: string,
  literal: LiteralRegion,
  evidenceSpan: SourceSpan,
  requiresDestructiveFirstStatement: boolean
): AnalyzerMatch[] {
  // Scan the SQL the database receives: escapes decoded, line continuations removed.
  const { text: sql, offsets } = decodeJavaScriptStringContent(
    source.slice(literal.contentSpan.start, literal.contentSpan.end)
  );
  const toSource = (span: SourceSpan): SourceSpan => ({
    start: literal.contentSpan.start + (offsets[span.start] ?? 0),
    end: literal.contentSpan.start + (offsets[span.end] ?? 0)
  });
  const sqlMatches = embeddedSqlMatches(sql, requiresDestructiveFirstStatement);
  return sqlMatches.map((sqlMatch) => {
    const span = toSource(sqlMatch.span);
    return {
      effect: sqlMatch.effect,
      span,
      evidenceSpan,
      lineOffset: span.start,
      ...(sqlMatch.target === undefined ? {} : { target: sqlMatch.target }),
      ...(sqlMatch.targetIdentity === undefined ? {} : { targetIdentity: sqlMatch.targetIdentity }),
      ...(sqlMatch.targetSpan === undefined ? {} : { targetSpan: toSource(sqlMatch.targetSpan) })
    };
  });
}

function embeddedSqlMatches(sql: string, requiresDestructiveFirstStatement: boolean) {
  const lexical = scanLexicalRegions(sql, "sql");
  const matches = scanDestructiveSql(sql, lexical);
  if (requiresDestructiveFirstStatement) {
    const firstToken = firstIdentifierStart(lexical.masked);
    if (!matches.some((match) => match.span.start === firstToken)) return [];
  }
  return matches;
}

function firstIdentifierStart(masked: string): number | undefined {
  for (let index = 0; index < masked.length; index += 1) {
    if (isIdentifierStart(masked[index] ?? "")) {
      return index;
    }
  }
  return undefined;
}

/**
 * The runtime value of a string or template literal's content, and for each of
 * its characters (plus the end) the offset in `raw` it came from.
 */
function decodeJavaScriptStringContent(raw: string): { text: string; offsets: number[] } {
  let text = "";
  const offsets: number[] = [];
  let index = 0;
  while (index < raw.length) {
    const start = index;
    let value = raw[index] ?? "";
    index += 1;
    if (value === "\\") {
      const escaped = readJavaScriptEscape(raw, index);
      value = escaped.value;
      index += escaped.length;
    }
    for (let unit = 0; unit < value.length; unit += 1) {
      offsets.push(start);
    }
    text += value;
  }
  offsets.push(raw.length);
  return { text, offsets };
}

const SINGLE_CHARACTER_ESCAPES: Record<string, string> = {
  "0": "\0",
  b: "\b",
  f: "\f",
  n: "\n",
  r: "\r",
  t: "\t",
  v: "\v"
};

function readJavaScriptEscape(raw: string, at: number): { value: string; length: number } {
  const char = raw[at] ?? "";
  if (char === "\r") {
    return { value: "", length: raw[at + 1] === "\n" ? 2 : 1 };
  }
  if (char === "\n" || char === "\u2028" || char === "\u2029") {
    return { value: "", length: 1 };
  }
  const single = SINGLE_CHARACTER_ESCAPES[char];
  if (single !== undefined) {
    return { value: single, length: 1 };
  }
  const hex =
    char === "x"
      ? /^[0-9A-Fa-f]{2}/.exec(raw.slice(at + 1))
      : char === "u"
        ? /^(?:[0-9A-Fa-f]{4}|\{[0-9A-Fa-f]{1,6}\})/.exec(raw.slice(at + 1))
        : null;
  if (hex) {
    const codePoint = Number.parseInt(hex[0].replace(/[{}]/g, ""), 16);
    if (codePoint <= 0x10ffff) {
      return { value: String.fromCodePoint(codePoint), length: 1 + hex[0].length };
    }
  }
  // Any other escaped character, such as \', \" or \q, stands for itself.
  return { value: char, length: char === "" ? 0 : 1 };
}

function findDirectRawSqlLiteral(
  source: string,
  lexical: LexicalScan,
  sinkEnd: number,
  allowsTaggedTemplate: boolean
): LiteralRegion | undefined {
  let cursor = skipTrivia(source, lexical.regionsByStart, sinkEnd);
  const taggedLiteral = literalAt(lexical.regionsByStart, cursor);

  if (allowsTaggedTemplate && taggedLiteral?.literalKind === "template") {
    return isUsableRawSqlLiteral(taggedLiteral) ? taggedLiteral : undefined;
  }
  if (source[cursor] !== "(") {
    return undefined;
  }

  cursor = skipTrivia(source, lexical.regionsByStart, cursor + 1);
  let literal = literalAt(lexical.regionsByStart, cursor);
  if (!literal && isSqlTemplateTagAt(lexical.masked, cursor)) {
    cursor = skipTrivia(source, lexical.regionsByStart, cursor + "sql".length);
    const taggedArgument = literalAt(lexical.regionsByStart, cursor);
    if (taggedArgument?.literalKind === "template") {
      literal = taggedArgument;
    }
  }
  if (!literal || !isUsableRawSqlLiteral(literal)) {
    return undefined;
  }

  const afterLiteral = skipTrivia(source, lexical.regionsByStart, literal.span.end);
  const nextToken = source[afterLiteral];
  return nextToken === ")" || nextToken === "," ? literal : undefined;
}

function isUsableRawSqlLiteral(literal: LiteralRegion): boolean {
  return literal.closed && literal.static;
}

function isSqlTemplateTagAt(masked: string, offset: number): boolean {
  if (masked.slice(offset, offset + "sql".length) !== "sql") {
    return false;
  }
  const next = masked[offset + "sql".length];
  return next === undefined || !isIdentifierPart(next);
}

function callEvidenceSpan(source: string, matchStart: number, matchEnd: number): SourceSpan {
  let start = lineStartOffset(source, matchStart);
  const prefix = source.slice(start, matchStart);
  if (source[matchStart] === "." && prefix.trim().length === 0 && start > 0) {
    const previousLineEnd = start - 1;
    const previousLineStart = lineStartOffset(source, previousLineEnd);
    if (source.slice(previousLineStart, previousLineEnd).trim().length > 0) {
      start = previousLineStart;
    }
  }

  const newline = source.indexOf("\n", matchEnd);
  const end = newline >= 0 ? newline : source.length;
  return trimHorizontalWhitespace(source, { start, end });
}

function lineStartOffset(source: string, offset: number): number {
  return source.lastIndexOf("\n", Math.max(0, offset - 1)) + 1;
}

function compareAnalyzerMatches(left: AnalyzerMatch, right: AnalyzerMatch): number {
  return (
    left.span.start - right.span.start ||
    left.span.end - right.span.end ||
    EFFECT_ORDER[left.effect] - EFFECT_ORDER[right.effect] ||
    left.evidenceSpan.start - right.evidenceSpan.start ||
    left.evidenceSpan.end - right.evidenceSpan.end ||
    (left.targetSpan?.start ?? left.span.start) - (right.targetSpan?.start ?? right.span.start)
  );
}

function collectLineStarts(source: string): number[] {
  const starts = [0];
  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === "\n") {
      starts.push(index + 1);
    }
  }
  return starts;
}

function lineNumberAtOffset(lineStarts: number[], offset: number): number {
  let low = 0;
  let high = lineStarts.length;

  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const start = lineStarts[middle];
    if (start !== undefined && start <= offset) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }

  return low;
}

function targetIdentityKey(identity: AnalyzerTargetIdentity | undefined): string {
  if (identity === undefined) {
    return "";
  }
  if (identity.kind === "orm") {
    return `orm:${identity.value}`;
  }
  return `sql:${identity.segments
    .map((segment) => `${segment.quoted ? "q" : "u"}${segment.value.length}:${segment.value}`)
    .join(".")}`;
}
