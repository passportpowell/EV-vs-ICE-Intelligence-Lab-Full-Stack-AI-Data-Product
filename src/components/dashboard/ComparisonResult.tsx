import { ChevronDown } from "lucide-react";
import { useState, type ReactNode } from "react";

import { money } from "@/lib/format";
import type { ScenarioResult } from "@/lib/types";
import { vehicleDisplayName } from "@/lib/vehicles";

const wholePounds = new Intl.NumberFormat("en-GB", {
  style: "currency",
  currency: "GBP",
  maximumFractionDigits: 0,
});

export function ComparisonResult({
  rows,
  ownershipYears,
}: {
  rows: readonly [ScenarioResult, ScenarioResult];
  ownershipYears: number;
}) {
  const [first, second] = rows;
  const difference = first.total_cost_gbp - second.total_cost_gbp;
  const cheaper = difference <= 0 ? first : second;
  const tied = Math.abs(difference) < 0.5;
  const maxCost = Math.max(first.total_cost_gbp, second.total_cost_gbp, 1);

  return (
    <section className="comparison-result" aria-labelledby="comparison-result-title">
      <h2 id="comparison-result-title">Estimated ownership cost over {ownershipYears} years</h2>
      <div className="comparison-verdict" role="status">
        <strong>{tied ? "About the same" : `${wholePounds.format(Math.abs(difference))} less`}</strong>
        <span>{tied ? "Estimated costs are within £1." : `with the ${cheaper.make} ${cheaper.model}`}</span>
      </div>
      <div className="comparison-bars">
        {rows.map((row, index) => (
          <div className="comparison-bar" key={index} data-slot={index === 0 ? "a" : "b"}>
            <div className="comparison-bar-label">
              <span>{vehicleDisplayName(row)}</span>
              <strong>{wholePounds.format(row.total_cost_gbp)}</strong>
            </div>
            <div className="comparison-bar-track" aria-hidden="true">
              <span style={{ width: `${(row.total_cost_gbp / maxCost) * 100}%` }} />
            </div>
          </div>
        ))}
      </div>
      <dl className="comparison-secondary">
        <div>
          <dt>Energy or fuel per year</dt>
          <dd>{money(first.annual_energy_cost_gbp)} <span>vs</span> {money(second.annual_energy_cost_gbp)}</dd>
        </div>
        <div>
          <dt>Lifecycle CO₂e</dt>
          <dd>{first.lifecycle_tonnes_co2e.toFixed(1)} t <span>vs</span> {second.lifecycle_tonnes_co2e.toFixed(1)} t</dd>
        </div>
      </dl>
    </section>
  );
}

export function DashboardDisclosure({ title, children }: { title: string; children: ReactNode }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <details className="dashboard-disclosure" onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary>
        {title}
        <ChevronDown size={18} aria-hidden="true" />
      </summary>
      {expanded ? <div className="dashboard-disclosure-content">{children}</div> : null}
    </details>
  );
}
