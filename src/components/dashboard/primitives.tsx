"use client";

import type { ReactNode } from "react";

import { formatControlValue, money } from "@/lib/format";
import type { ScenarioResult } from "@/lib/types";
import { vehicleDisplayName } from "@/lib/vehicles";

export function RangeField({
  label,
  value,
  min,
  max,
  step,
  onChange,
  prefix = "",
  suffix = "",
  name,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  prefix?: string;
  suffix?: string;
  name?: string;
}) {
  const display = `${prefix}${formatControlValue(value)}${suffix}`;
  return (
    <label className="control-field range-field">
      <span>
        {label}
        <output>{display}</output>
      </span>
      <input
        aria-valuetext={display}
        max={max}
        min={min}
        name={name}
        onChange={(event) => {
          const parsed = Number(event.target.value);
          if (Number.isFinite(parsed)) onChange(parsed);
        }}
        step={step}
        type="range"
        value={value}
      />
    </label>
  );
}

export function NumberField({
  label,
  value,
  min,
  max,
  step,
  onChange,
  name,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
  name?: string;
}) {
  return (
    <label className="tariff-field">
      <span>{label}</span>
      <input
        autoComplete="off"
        inputMode="decimal"
        max={max}
        min={min}
        name={name}
        onChange={(event) => {
          const raw = event.target.value;
          if (raw === "") return;
          const parsed = Number(raw);
          if (Number.isFinite(parsed)) {
            onChange(Math.min(Math.max(parsed, min), max));
          }
        }}
        step={step}
        type="number"
        value={Number.isFinite(value) ? value : min}
      />
    </label>
  );
}

export function MetricTile({
  icon,
  label,
  value,
  detail,
}: {
  icon: ReactNode;
  label: string;
  value: string;
  detail: string;
}) {
  return (
    <article className="metric-tile">
      <div className="metric-icon">{icon}</div>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{detail}</small>
    </article>
  );
}

export function PanelTitle({
  icon,
  title,
  actions,
  id,
}: {
  icon: ReactNode;
  title: string;
  actions?: ReactNode;
  id?: string;
}) {
  return (
    <div className="panel-title-row">
      <div className="panel-title">
        {icon}
        <h2 id={id}>{title}</h2>
      </div>
      {actions ? <div className="panel-title-actions">{actions}</div> : null}
    </div>
  );
}

export function PanelIntro({ children }: { children: ReactNode }) {
  return <p className="panel-intro">{children}</p>;
}

export function VehicleTooltip({
  active,
  payload,
}: {
  active?: boolean;
  payload?: Array<{ payload: ScenarioResult }>;
}) {
  if (!active || !payload?.[0]) {
    return null;
  }
  const row = payload[0].payload;
  return (
    <div className="chart-tooltip">
      <strong>{vehicleDisplayName(row)}</strong>
      <span>
        {row.model_year} {row.powertrain} · {row.segment}
      </span>
      <span>{money(row.total_cost_per_mile_gbp)}/mile</span>
      <span>{row.lifecycle_tonnes_co2e} tCO₂e</span>
    </div>
  );
}
