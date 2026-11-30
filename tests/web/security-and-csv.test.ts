import { describe, expect, it } from "vitest";

import { runPortfolioAgent } from "@/lib/agent";
import { calculateVehicleScenario, scenarioToOverrides } from "@/lib/calculations";
import {
  assertValidPngHeader,
  InvalidConnectorImageError,
  MAX_PNG_BYTES,
} from "@/lib/connector-classifier";
import { buildComparisonCsv, escapeCsvCell } from "@/lib/csv";
import { dataset } from "@/lib/data";
import { clampNumber, getSiteUrl } from "@/lib/http";

describe("security, bounds, and CSV hardening", () => {
  it("neutralises spreadsheet formula injection in CSV exports", () => {
    expect(escapeCsvCell("=CMD('calc')")).toBe("'=CMD('calc')");
    expect(escapeCsvCell("+1+2")).toBe("'+1+2");
    expect(escapeCsvCell("-42")).toBe("'-42");
    expect(escapeCsvCell("@SUM(A1)")).toBe("'@SUM(A1)");
    expect(escapeCsvCell('Tesla, "Model 3"')).toBe('"Tesla, ""Model 3"""');

    const scenario = dataset.scenarios[0];
    const row = calculateVehicleScenario(
      dataset.vehicles[0],
      scenarioToOverrides(scenario),
      scenario.scenario_id
    );
    const csv = buildComparisonCsv([row], dataset.vehicles);
    expect(csv.split("\n")).toHaveLength(2);
    expect(csv).toContain("Cost Per Mile (GBP)");
  });

  it("rejects malformed PNG headers and oversized decompression-bomb dimensions", () => {
    expect(() => assertValidPngHeader(Buffer.alloc(0))).toThrow(
      InvalidConnectorImageError
    );

    expect(() =>
      assertValidPngHeader(Buffer.from("not a png file at all"))
    ).toThrow(InvalidConnectorImageError);

    // Valid PNG magic + IHDR declaring 65535 x 65535
    const bomb = Buffer.alloc(32);
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bomb, 0);
    bomb.writeUInt32BE(13, 8);
    bomb.write("IHDR", 12, "ascii");
    bomb.writeUInt32BE(65535, 16);
    bomb.writeUInt32BE(65535, 20);
    expect(() => assertValidPngHeader(bomb)).toThrow(/dimensions/i);

    // Valid 64x64 header passes header check
    const valid = Buffer.from(bomb);
    valid.writeUInt32BE(64, 16);
    valid.writeUInt32BE(64, 20);
    expect(() => assertValidPngHeader(valid)).not.toThrow();

    // Exceeding byte cap fails with 413
    const huge = Buffer.alloc(MAX_PNG_BYTES + 1);
    expect(() => assertValidPngHeader(huge)).toThrow(/limit/i);
  });

  it("guards calculations against zero or non-finite inputs", () => {
    const scenario = dataset.scenarios[0];
    const base = scenarioToOverrides(scenario);
    const result = calculateVehicleScenario(dataset.vehicles[0], {
      ...base,
      annualMiles: 0,
      ownershipYears: 0,
    });
    expect(Number.isFinite(result.total_cost_per_mile_gbp)).toBe(true);
    expect(Number.isFinite(result.annual_energy_cost_gbp)).toBe(true);
    expect(clampNumber(Number.NaN, 10, 100, 42)).toBe(42);
    expect(clampNumber(500, 10, 100, 42)).toBe(100);
    expect(getSiteUrl()).toMatch(/^https?:\/\//);
  });

  it("evaluates agent recommendations with live dashboard overrides", () => {
    const res = runPortfolioAgent(dataset, "lowest cost commuter", {
      annualMiles: 24000,
      ownershipYears: 5,
      homeChargingSharePct: 95,
    });
    expect(res.scenario_id).toBe("live_dashboard");
    expect(res.recommendation).not.toBeNull();
    expect(res.answer).toContain("active calculator assumptions");
  });
});
