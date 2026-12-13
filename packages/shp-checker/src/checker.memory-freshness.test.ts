import { describe, expect, test } from "bun:test";
import {
  formatDiagnostics,
  listShapeObligations,
  parseShapeModule,
  requireIsoCalendarDate,
  type CheckOptions
} from "./index.ts";
import { checkShapeSource, contextRef, fnTarget } from "./test-support.ts";

describe("Shape memory freshness checking", () => {
  function refactorMemorySource(reviewBy?: string): string {
    const reviewByLine = reviewBy === undefined ? "" : `\n        when { review_by "${reviewBy}" }`;
    return `
      module bridge

      resource Attestation

      component BridgePoller {
        owns Attestation
        grants Read<Attestation>

        fn pollAttestation : RefactorSensitive
          effects complete {
            Read<Attestation>
          }
      }

      memory BridgePollingDelayConstraint : ${contextRef("RefactorConstraint", fnTarget("BridgePoller.pollAttestation"))} {
        applies_to fn BridgePoller.pollAttestation
        status Unexplained
        confidence High
        summary "Earlier attempts to lower this delay caused settlement failures."
        who { owner BridgeTeam }${reviewByLine}
      }
    `;
  }

  function checkWithFreshness(source: string, freshnessDate?: string) {
    return checkShapeSource(source, {
      freshnessDate: freshnessDate === undefined ? undefined : requireIsoCalendarDate(freshnessDate)
    });
  }

  test("flags design memory whose review_by is before the freshness date", () => {
    const result = checkWithFreshness(refactorMemorySource("2026-01-01"), "2026-05-30");
    const output = formatDiagnostics(result);

    expect(result.exitCode).toBe(1);
    expect(output).toContain("stale design memory");
    expect(output).toContain("memory BridgePollingDelayConstraint");
    expect(output).toContain("review_by date 2026-01-01 is before 2026-05-30");
  });

  test("keeps memory fresh on the review_by date itself", () => {
    const result = checkWithFreshness(refactorMemorySource("2026-05-30"), "2026-05-30");

    expect(result.exitCode).toBe(0);
  });

  test("treats future review_by dates as fresh", () => {
    const result = checkWithFreshness(refactorMemorySource("2027-01-01"), "2026-05-30");

    expect(result.exitCode).toBe(0);
  });

  test("ignores memory without a review_by date", () => {
    const result = checkWithFreshness(refactorMemorySource(), "2026-05-30");

    expect(result.exitCode).toBe(0);
  });

  test("rejects non-ISO review_by values on every run, with or without a freshness date", () => {
    // A value the freshness check cannot read would never fall due, so it is an
    // error even when freshness is not checked (design-memory.md, Review dates).
    for (const freshnessDate of ["2026-05-30", undefined]) {
      const result = checkWithFreshness(refactorMemorySource("soon"), freshnessDate);
      const invalid = result.diagnostics.find(
        (diagnostic) => diagnostic.kind === "invalid_review_by"
      );

      expect(result.exitCode).toBe(1);
      expect(invalid).toMatchObject({
        guardKind: "memory",
        guard: "bridge::BridgePollingDelayConstraint",
        value: "soon"
      });
      expect(result.diagnostics.some((diagnostic) => diagnostic.kind === "stale_memory")).toBe(
        false
      );
    }
  });

  test("rejects calendar-invalid and unpadded ISO-shaped review_by values", () => {
    // These look like dates but are not YYYY-MM-DD calendar dates. The calendar
    // check in isIsoCalendarDate must reject them; `Date` can roll such a value
    // forward (2026-02-30 -> 2026-03-02) into a real date that freshness
    // checking would then enforce.
    for (const invalid of ["2026-02-30", "2026-13-40", "2026-8-18"]) {
      const result = checkWithFreshness(refactorMemorySource(invalid), "2026-05-30");
      expect(result.exitCode).toBe(1);
      expect(formatDiagnostics(result)).toContain(
        `memory BridgePollingDelayConstraint has review_by ${JSON.stringify(invalid)}, which is not a YYYY-MM-DD calendar date`
      );
    }
  });

  test("never reports staleness when freshness checking is disabled", () => {
    const result = checkWithFreshness(refactorMemorySource("2020-01-01"));

    expect(result.exitCode).toBe(0);
  });

  test("flags stale rationale review_by dates as well", () => {
    const result = checkWithFreshness(
      `
        module gateway

        resource PolicySnapshot

        component Gateway {
          owns PolicySnapshot
          grants Read<PolicySnapshot>

          fn derivePolicyDecision : PreserveInline
            effects complete {
              Read<PolicySnapshot>
            }
        }

        rationale DerivePolicyDecisionInline : ${contextRef("InlineRationale", fnTarget("Gateway.derivePolicyDecision"))} {
          applies_to fn Gateway.derivePolicyDecision
          why Auditability
          summary "Reviewers inspect the full authorization branch locally."
          who { owner GatewayTeam }
          when { review_by "2025-01-01" }
        }
      `,
      "2026-05-30"
    );
    const output = formatDiagnostics(result);

    expect(result.exitCode).toBe(1);
    expect(output).toContain("stale design memory");
    expect(output).toContain("rationale DerivePolicyDecisionInline");
  });

  test("surfaces stale design memory through obligations in strict freshness mode", () => {
    const parsed = parseShapeModule(refactorMemorySource("2026-01-01"));
    if (!parsed.ok) {
      throw new Error("expected module to parse");
    }

    const withFreshness = listShapeObligations([parsed.module], {
      freshnessDate: requireIsoCalendarDate("2026-05-30")
    });
    expect(withFreshness).toContain("stale design memory:");
    expect(withFreshness).toContain(
      "memory BridgePollingDelayConstraint review_by 2026-01-01 is before 2026-05-30"
    );

    const withoutFreshness = listShapeObligations([parsed.module]);
    expect(withoutFreshness).not.toContain("stale design memory");
  });

  test("rejects invalid public checker freshness dates before rule evaluation", () => {
    const unsafeOptions = { freshnessDate: "2026-02-30" } as unknown as CheckOptions;

    expect(() => checkShapeSource(refactorMemorySource("2026-01-01"), unsafeOptions)).toThrow(
      "CheckOptions.freshnessDate must be an ISO YYYY-MM-DD calendar date"
    );
  });
});
