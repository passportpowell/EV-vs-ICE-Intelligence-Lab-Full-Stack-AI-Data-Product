import type {
  BreakEvenStatus,
  PowertrainSummary,
  Scenario,
  ScenarioOverrides,
  ScenarioResult,
  Vehicle
} from "@/lib/types";

const MILES_TO_KM = 1.609344;

export const OVERRIDE_BOUNDS: Record<keyof ScenarioOverrides, [number, number]> = {
  annualMiles: [500, 100000],
  ownershipYears: [1, 20],
  urbanSharePct: [0, 100],
  motorwaySharePct: [0, 100],
  petrolGbpPerLitre: [0.5, 5],
  dieselGbpPerLitre: [0.5, 5],
  homeElectricityGbpPerKwh: [0.01, 2],
  publicRapidGbpPerKwh: [0.05, 3],
  homeChargingSharePct: [0, 100],
  gridGco2ePerKwh: [0, 1000],
  evStandingChargeGbpPerDay: [0, 5],
  standingChargeAllocationPct: [0, 100],
};

/** Keep only known, finite override fields, clamped to their bounds. */
export function sanitiseOverrides(raw: unknown): Partial<ScenarioOverrides> {
  const out: Partial<ScenarioOverrides> = {};
  if (!raw || typeof raw !== "object") return out;
  for (const [key, [min, max]] of Object.entries(OVERRIDE_BOUNDS)) {
    const value = Number((raw as Record<string, unknown>)[key]);
    if ((raw as Record<string, unknown>)[key] === undefined || !Number.isFinite(value)) continue;
    out[key as keyof ScenarioOverrides] = Math.min(Math.max(value, min), max);
  }
  if ((out.urbanSharePct ?? 0) + (out.motorwaySharePct ?? 0) > 100) {
    delete out.urbanSharePct;
    delete out.motorwaySharePct;
  }
  return out;
}
const ICE_UPSTREAM_MULTIPLIER = 1.18;

export function scenarioToOverrides(scenario: Scenario): ScenarioOverrides {
  return {
    annualMiles: scenario.annual_miles,
    ownershipYears: scenario.ownership_years,
    urbanSharePct: scenario.urban_share_pct,
    motorwaySharePct: scenario.motorway_share_pct,
    petrolGbpPerLitre: scenario.petrol_gbp_per_litre,
    dieselGbpPerLitre: scenario.diesel_gbp_per_litre,
    homeElectricityGbpPerKwh: scenario.home_electricity_gbp_per_kwh,
    publicRapidGbpPerKwh: scenario.public_rapid_gbp_per_kwh,
    homeChargingSharePct: scenario.home_charging_share_pct,
    gridGco2ePerKwh: scenario.grid_gco2e_per_kwh,
    evStandingChargeGbpPerDay: 0,
    standingChargeAllocationPct: 0
  };
}

export function weightedElectricityPrice(input: ScenarioOverrides): number {
  const homeShare = input.homeChargingSharePct / 100;
  return (
    homeShare * input.homeElectricityGbpPerKwh +
    (1 - homeShare) * input.publicRapidGbpPerKwh
  );
}

export function adjustedEfficiency(vehicle: Vehicle, input: ScenarioOverrides): number {
  const urbanDelta = (input.urbanSharePct - 42) / 100;
  const motorwayDelta = (input.motorwaySharePct - 34) / 100;
  const factor =
    vehicle.fuel_type === "electric"
      ? 1 - 0.08 * urbanDelta + 0.14 * motorwayDelta
      : 1 + 0.12 * urbanDelta + 0.06 * motorwayDelta;

  return round(Math.max(vehicle.efficiency_value * factor, vehicle.efficiency_value * 0.82), 3);
}

export function depreciationCost(vehicle: Vehicle, ownershipYears: number): number {
  const ownershipFraction =
    1 - Math.pow(1 - vehicle.depreciation_3yr_pct, ownershipYears / 3);
  return vehicle.purchase_price_gbp * Math.min(ownershipFraction, 0.86);
}

export function calculateVehicleScenario(
  vehicle: Vehicle,
  input: ScenarioOverrides,
  scenarioId = "custom"
): ScenarioResult {
  const annualMiles = Math.max(input.annualMiles, 1);
  const ownershipYears = Math.max(input.ownershipYears, 1);
  const distanceKm = annualMiles * ownershipYears * MILES_TO_KM;
  const totalMiles = annualMiles * ownershipYears;
  const efficiency = adjustedEfficiency(vehicle, input);
  const energyUnits = (distanceKm * efficiency) / 100;

  const isEv = vehicle.fuel_type === "electric";
  const unitEnergyCost = isEv
    ? energyUnits * weightedElectricityPrice(input)
    : energyUnits *
      (vehicle.fuel_type === "diesel"
        ? input.dieselGbpPerLitre
        : input.petrolGbpPerLitre);
  const standingCost = isEv
    ? (input.evStandingChargeGbpPerDay ?? 0) *
      365 *
      ownershipYears *
      ((input.standingChargeAllocationPct ?? 0) / 100)
    : 0;
  const energyCost = unitEnergyCost + standingCost;
  const usePhaseKg = isEv
    ? (energyUnits * input.gridGco2ePerKwh) / 1000
    : ((vehicle.tailpipe_gco2_per_km * distanceKm) / 1000) *
      ICE_UPSTREAM_MULTIPLIER;
  const maintenanceCost = vehicle.annual_maintenance_gbp * ownershipYears;
  const depreciation = depreciationCost(vehicle, ownershipYears);
  const totalCost = depreciation + energyCost + maintenanceCost;
  const lifecycleKg = vehicle.manufacturing_gco2e_kg + usePhaseKg;

  return {
    scenario_id: scenarioId,
    vehicle_id: vehicle.id,
    make: vehicle.make,
    model: vehicle.model,
    trim: vehicle.trim,
    model_year: vehicle.model_year,
    available_from_year: vehicle.available_from_year,
    available_to_year: vehicle.available_to_year,
    uk_market_status: vehicle.uk_market_status,
    body_style: vehicle.body_style,
    segment: vehicle.segment,
    powertrain: vehicle.powertrain,
    fuel_type: vehicle.fuel_type,
    annual_miles: annualMiles,
    ownership_years: ownershipYears,
    adjusted_efficiency: efficiency,
    efficiency_unit: vehicle.efficiency_unit,
    energy_unit: isEv ? "kWh" : "litres",
    energy_units_used: round(energyUnits, 1),
    energy_cost_gbp: round(energyCost, 2),
    maintenance_cost_gbp: round(maintenanceCost, 2),
    depreciation_cost_gbp: round(depreciation, 2),
    total_cost_gbp: round(totalCost, 2),
    total_cost_per_mile_gbp: round(totalCost / totalMiles, 3),
    annual_energy_cost_gbp: round(energyCost / ownershipYears, 2),
    use_phase_kgco2e: round(usePhaseKg, 1),
    manufacturing_kgco2e: round(vehicle.manufacturing_gco2e_kg, 1),
    lifecycle_kgco2e: round(lifecycleKg, 1),
    lifecycle_tonnes_co2e: round(lifecycleKg / 1000, 2),
    break_even_miles_vs_segment_ice: null
  };
}

export function calculateFleet(
  vehicles: Vehicle[],
  input: ScenarioOverrides,
  scenarioId = "custom"
): ScenarioResult[] {
  const rows = vehicles.map((vehicle) =>
    calculateVehicleScenario(vehicle, input, scenarioId)
  );

  return addBreakEvenMiles(rows);
}

export function addBreakEvenMiles(rows: ScenarioResult[]): ScenarioResult[] {
  return rows.map((row) => {
    if (row.fuel_type !== "electric") {
      return row;
    }

    const iceReference = rows
      .filter((candidate) => candidate.segment === row.segment)
      .filter((candidate) => candidate.fuel_type !== "electric")
      .sort((a, b) => a.total_cost_per_mile_gbp - b.total_cost_per_mile_gbp)[0];

    if (!iceReference) {
      return { ...row, break_even_status: "no_reference" as const };
    }

    const miles = row.annual_miles * row.ownership_years;
    const evRunningCost =
      (row.energy_cost_gbp + row.maintenance_cost_gbp) / miles;
    const iceRunningCost =
      (iceReference.energy_cost_gbp + iceReference.maintenance_cost_gbp) / miles;
    const saving = iceRunningCost - evRunningCost;
    const capitalDelta =
      row.depreciation_cost_gbp - iceReference.depreciation_cost_gbp;

    let status: BreakEvenStatus;
    if (saving > 0) {
      status = capitalDelta <= 0 ? "cheaper_from_start" : "after_miles";
    } else {
      status = capitalDelta < 0 ? "upfront_only" : "never";
    }

    return {
      ...row,
      break_even_miles_vs_segment_ice:
        saving > 0 ? Math.max(Math.round(capitalDelta / saving), 0) : null,
      break_even_status: status,
      break_even_reference_vehicle_id: iceReference.vehicle_id,
      break_even_reference_label: `${iceReference.make} ${iceReference.model} ${iceReference.trim}`
    };
  });
}

export const SENSITIVITY = { depreciationPct: 20, energyPricePct: 15 } as const;

/**
 * Low / central / high cost per mile when depreciation moves by
 * SENSITIVITY.depreciationPct and energy prices by SENSITIVITY.energyPricePct.
 */
export function costPerMileRange(row: ScenarioResult): {
  low: number;
  central: number;
  high: number;
} {
  const miles = Math.max(row.annual_miles * row.ownership_years, 1);
  const dep = SENSITIVITY.depreciationPct / 100;
  const energy = SENSITIVITY.energyPricePct / 100;
  const total = (depFactor: number, energyFactor: number) =>
    (row.depreciation_cost_gbp * depFactor +
      row.energy_cost_gbp * energyFactor +
      row.maintenance_cost_gbp) /
    miles;
  return {
    low: round(total(1 - dep, 1 - energy), 3),
    central: row.total_cost_per_mile_gbp,
    high: round(total(1 + dep, 1 + energy), 3)
  };
}

export function summariseByPowertrain(rows: ScenarioResult[]): PowertrainSummary[] {
  const groups = new Map<string, ScenarioResult[]>();
  for (const row of rows) {
    groups.set(row.powertrain, [...(groups.get(row.powertrain) ?? []), row]);
  }

  return Array.from(groups, ([powertrain, group]) => ({
    scenario_id: group[0]?.scenario_id ?? "custom",
    powertrain,
    vehicles: group.length,
    avg_total_cost_per_mile_gbp: average(group, "total_cost_per_mile_gbp"),
    avg_total_cost_gbp: average(group, "total_cost_gbp"),
    avg_lifecycle_tonnes_co2e: average(group, "lifecycle_tonnes_co2e"),
    avg_annual_energy_cost_gbp: average(group, "annual_energy_cost_gbp"),
    avg_use_phase_kgco2e: average(group, "use_phase_kgco2e")
  })).sort(
    (a, b) => a.avg_total_cost_per_mile_gbp - b.avg_total_cost_per_mile_gbp
  );
}

export function bestByCost(rows: ScenarioResult[]): ScenarioResult | undefined {
  return [...rows].sort(
    (a, b) => a.total_cost_per_mile_gbp - b.total_cost_per_mile_gbp
  )[0];
}

export function bestByEmissions(rows: ScenarioResult[]): ScenarioResult | undefined {
  return [...rows].sort(
    (a, b) => a.lifecycle_tonnes_co2e - b.lifecycle_tonnes_co2e
  )[0];
}

export function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

function average<T extends Record<string, unknown>>(rows: T[], key: keyof T): number {
  return round(
    rows.reduce((total, row) => total + Number(row[key]), 0) / rows.length,
    3
  );
}
