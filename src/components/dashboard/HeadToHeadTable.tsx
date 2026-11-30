import { costPerMileRange } from "@/lib/calculations";
import { money } from "@/lib/format";
import type { ScenarioResult } from "@/lib/types";
import { vehicleDisplayName } from "@/lib/vehicles";

export function HeadToHeadTable({
  rows,
  ownershipYears,
}: {
  rows: readonly [ScenarioResult, ScenarioResult];
  ownershipYears: number;
}) {
  const [a, b] = rows;
  const rangeA = costPerMileRange(a);
  const rangeB = costPerMileRange(b);
  const lines: Array<{
    label: string;
    a: string;
    b: string;
    diff: number;
    format: (value: number) => string;
  }> = [
    {
      label: "Energy or fuel per year",
      a: money(a.annual_energy_cost_gbp),
      b: money(b.annual_energy_cost_gbp),
      diff: a.annual_energy_cost_gbp - b.annual_energy_cost_gbp,
      format: money,
    },
    {
      label: `Depreciation over ${ownershipYears} years`,
      a: money(a.depreciation_cost_gbp),
      b: money(b.depreciation_cost_gbp),
      diff: a.depreciation_cost_gbp - b.depreciation_cost_gbp,
      format: money,
    },
    {
      label: `Maintenance over ${ownershipYears} years`,
      a: money(a.maintenance_cost_gbp),
      b: money(b.maintenance_cost_gbp),
      diff: a.maintenance_cost_gbp - b.maintenance_cost_gbp,
      format: money,
    },
    {
      label: `Total cost over ${ownershipYears} years`,
      a: money(a.total_cost_gbp),
      b: money(b.total_cost_gbp),
      diff: a.total_cost_gbp - b.total_cost_gbp,
      format: money,
    },
    {
      label: "Cost per mile (low–high)",
      a: `${money(a.total_cost_per_mile_gbp)} (${money(rangeA.low)}–${money(rangeA.high)})`,
      b: `${money(b.total_cost_per_mile_gbp)} (${money(rangeB.low)}–${money(rangeB.high)})`,
      diff: a.total_cost_per_mile_gbp - b.total_cost_per_mile_gbp,
      format: (value) => money(value),
    },
    {
      label: "Lifecycle CO₂e",
      a: `${a.lifecycle_tonnes_co2e.toFixed(1)} t`,
      b: `${b.lifecycle_tonnes_co2e.toFixed(1)} t`,
      diff: a.lifecycle_tonnes_co2e - b.lifecycle_tonnes_co2e,
      format: (value) => `${value.toFixed(1)} t`,
    },
  ];
  return (
    <div className="table-wrap">
      <table>
        <caption className="sr-only">
          {vehicleDisplayName(a)} compared with {vehicleDisplayName(b)}
        </caption>
        <thead>
          <tr>
            <th scope="col">Measure</th>
            <th scope="col">{vehicleDisplayName(a)}</th>
            <th scope="col">{vehicleDisplayName(b)}</th>
            <th scope="col">A minus B</th>
          </tr>
        </thead>
        <tbody>
          {lines.map((line) => (
            <tr key={line.label}>
              <th scope="row">{line.label}</th>
              <td>{line.a}</td>
              <td>{line.b}</td>
              <td data-sign={line.diff > 0 ? "up" : line.diff < 0 ? "down" : "flat"}>
                {line.diff > 0 ? "+" : line.diff < 0 ? "−" : ""}
                {line.format(Math.abs(line.diff))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
