import type { ScenarioResult, Vehicle } from "@/lib/types";

const FORMULA_PREFIX_RE = /^[=+\-@\t\r]/;

/**
 * Escape a CSV field per RFC 4180 and neutralise spreadsheet formula injection
 * (cells beginning with =, +, -, @, tab, or carriage return).
 */
export function escapeCsvCell(raw: string | number | null | undefined): string {
  const text = raw === null || raw === undefined ? "" : String(raw);
  const safe = FORMULA_PREFIX_RE.test(text) ? `'${text}` : text;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

/**
 * Serialize ranked comparison rows into a formula-safe CSV string.
 */
export function buildComparisonCsv(
  rows: ScenarioResult[],
  vehicles: Vehicle[]
): string {
  const priceById = new Map(vehicles.map((v) => [v.id, v.purchase_price_gbp]));
  const headers = [
    "Vehicle",
    "Model Year",
    "Powertrain",
    "Segment",
    "Cost Per Mile (GBP)",
    "Lifecycle CO2e (tonnes)",
    "Annual Energy Cost (GBP)",
    "Total Period Cost (GBP)",
    "Break-even Miles vs Segment ICE",
    "Purchase Price (GBP)",
    "Adjusted Efficiency",
    "Efficiency Unit",
  ];

  const lines = [
    headers.map(escapeCsvCell).join(","),
    ...rows.map((r) => {
      const purchasePrice = priceById.get(r.vehicle_id) ?? "n/a";
      return [
        `${r.make} ${r.model} ${r.trim}`.trim(),
        r.model_year,
        r.powertrain,
        r.segment,
        r.total_cost_per_mile_gbp.toFixed(3),
        r.lifecycle_tonnes_co2e.toFixed(2),
        r.annual_energy_cost_gbp.toFixed(2),
        r.total_cost_gbp.toFixed(2),
        r.break_even_miles_vs_segment_ice ?? "n/a",
        purchasePrice,
        r.adjusted_efficiency.toFixed(2),
        r.efficiency_unit,
      ]
        .map(escapeCsvCell)
        .join(",");
    }),
  ];

  return lines.join("\n");
}
