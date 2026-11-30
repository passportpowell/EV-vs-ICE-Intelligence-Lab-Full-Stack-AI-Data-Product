import { describe, expect, it } from "vitest";

import { calculateFleet, scenarioToOverrides } from "@/lib/calculations";
import { dataset } from "@/lib/data";
import { summariseUnitRates } from "@/lib/octopus";

// The Python pipeline precomputes scenario_results; the dashboard and API
// recompute them in TypeScript. Both engines must agree on every row.
describe("Python and TypeScript calculation parity", () => {
  for (const scenario of dataset.scenarios) {
    it(`matches precomputed results for ${scenario.scenario_id}`, () => {
      const precomputed = new Map(
        dataset.scenario_results
          .filter((row) => row.scenario_id === scenario.scenario_id)
          .map((row) => [row.vehicle_id, row])
      );
      const recomputed = calculateFleet(
        dataset.vehicles,
        scenarioToOverrides(scenario),
        scenario.scenario_id
      );

      expect(recomputed.length).toBe(precomputed.size);
      for (const row of recomputed) {
        const expected = precomputed.get(row.vehicle_id);
        expect(expected, row.vehicle_id).toBeDefined();
        expect(row.total_cost_gbp).toBeCloseTo(expected!.total_cost_gbp, 0);
        expect(row.energy_cost_gbp).toBeCloseTo(expected!.energy_cost_gbp, 0);
        expect(row.lifecycle_kgco2e).toBeCloseTo(expected!.lifecycle_kgco2e, -1);
        const be = row.break_even_miles_vs_segment_ice ?? null;
        const expectedBe = expected!.break_even_miles_vs_segment_ice ?? null;
        if (be === null || expectedBe === null) {
          expect(be, row.vehicle_id).toBe(expectedBe);
        } else {
          expect(Math.abs(be - expectedBe), row.vehicle_id).toBeLessThanOrEqual(2);
        }
      }
    });
  }

  it("labels every EV with an explicit break-even state and reference", () => {
    const scenario = dataset.scenarios[0];
    const rows = calculateFleet(dataset.vehicles, scenarioToOverrides(scenario));
    for (const row of rows.filter((r) => r.fuel_type === "electric")) {
      expect(row.break_even_status).toBeDefined();
      if (row.break_even_status === "after_miles") {
        expect(row.break_even_miles_vs_segment_ice).toBeGreaterThan(0);
      }
      if (row.break_even_status !== "no_reference") {
        expect(row.break_even_reference_label).toBeTruthy();
      }
    }
  });
});

describe("Octopus unit-rate summaries", () => {
  const now = new Date("2026-12-01T12:00:00Z");

  it("reads off-peak and peak from a time-of-use schedule", () => {
    const summary = summariseUnitRates(
      [
        { value_inc_vat: 34.53, valid_from: "2026-12-01T05:30:00Z", valid_to: "2026-12-02T00:30:00Z" },
        { value_inc_vat: 9.4, valid_from: "2026-12-01T00:30:00Z", valid_to: "2026-12-01T05:30:00Z" },
      ],
      now
    );
    expect(summary?.rate_basis).toBe("time_of_use");
    expect(summary?.off_peak_p_per_kwh).toBe(9.4);
    expect(summary?.peak_p_per_kwh).toBe(34.53);
    // 5 h at 9.4p and 19 h at 34.53p.
    expect(summary?.unit_rate_p_per_kwh).toBeCloseTo((5 * 9.4 + 19 * 34.53) / 24, 1);
  });

  it("estimates Agile off-peak from the cheapest six hours", () => {
    const start = Date.parse("2026-12-01T00:00:00Z");
    const bands = Array.from({ length: 48 }, (_, i) => ({
      value_inc_vat: i < 12 ? 10 : 30 + (i % 5),
      valid_from: new Date(start + i * 30 * 60 * 1000).toISOString(),
      valid_to: new Date(start + (i + 1) * 30 * 60 * 1000).toISOString(),
    })).reverse();
    const summary = summariseUnitRates(bands, now);
    expect(summary?.rate_basis).toBe("half_hourly_estimate");
    expect(summary?.off_peak_p_per_kwh).toBe(10);
  });

  it("marks schedules that stopped updating as dated references", () => {
    const summary = summariseUnitRates(
      [
        { value_inc_vat: 7, valid_from: "2025-06-30T22:30:00Z", valid_to: "2025-07-01T04:30:00Z" },
        { value_inc_vat: 28, valid_from: "2025-06-30T04:30:00Z", valid_to: "2025-06-30T22:30:00Z" },
      ],
      now
    );
    expect(summary?.rate_basis).toBe("dated_reference");
  });
});
