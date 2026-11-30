import { type NextRequest, NextResponse } from "next/server";

import { dataset, getScenario } from "@/lib/data";
import { clampNumber } from "@/lib/http";
import {
  buildEnergyComparisonRows,
  tariffRateInputFromTariff,
} from "@/lib/tariffs";
import type { ScenarioOverrides, TariffRateInput } from "@/lib/types";

export function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const scenario = getScenario(searchParams.get("scenario") ?? undefined);
  const tariff =
    dataset.ev_tariffs.find(
      (item) => item.tariff_id === searchParams.get("tariffId")
    ) ??
    dataset.ev_tariffs.find(
      (item) => item.tariff_id === "intelligent-octopus-go"
    ) ??
    dataset.ev_tariffs[0];
  const selectedVehicle =
    dataset.vehicles.find(
      (vehicle) => vehicle.id === searchParams.get("vehicleId")
    ) ?? dataset.vehicles[0];

  const tariffInput: TariffRateInput = tariffRateInputFromTariff(tariff);
  assignClamped(searchParams, tariffInput, "offPeakPPerKwh", "offPeakPPerKwh", 0, 200);
  assignClamped(searchParams, tariffInput, "peakPPerKwh", "peakPPerKwh", 0, 200);
  assignClamped(searchParams, tariffInput, "offPeakSharePct", "offPeakSharePct", 0, 100);
  assignClamped(
    searchParams,
    tariffInput,
    "standingChargePPerDay",
    "standingChargePPerDay",
    0,
    300
  );
  assignClamped(
    searchParams,
    tariffInput,
    "standingChargeAllocationPct",
    "standingChargeAllocationPct",
    0,
    100
  );

  const overrides: ScenarioOverrides = {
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
    evStandingChargeGbpPerDay: tariffInput.standingChargePPerDay / 100,
    standingChargeAllocationPct: tariffInput.standingChargeAllocationPct,
  };
  assignClamped(searchParams, overrides, "annualMiles", "annualMiles", 500, 100000);
  assignClamped(searchParams, overrides, "ownershipYears", "ownershipYears", 1, 20);
  assignClamped(
    searchParams,
    overrides,
    "homeChargingSharePct",
    "homeChargingSharePct",
    0,
    100
  );
  assignClamped(
    searchParams,
    overrides,
    "publicRapidGbpPerKwh",
    "publicRapidGbpPerKwh",
    0.05,
    3
  );
  assignPencePerLitre(searchParams, overrides, "petrolPPerLitre", "petrolGbpPerLitre");
  assignPencePerLitre(searchParams, overrides, "dieselPPerLitre", "dieselGbpPerLitre");

  return NextResponse.json({
    scenario: scenario.scenario_id,
    selected_tariff: tariff,
    input: {
      tariff: tariffInput,
      annual_miles: overrides.annualMiles,
      home_charging_share_pct: overrides.homeChargingSharePct,
      petrol_gbp_per_litre: overrides.petrolGbpPerLitre,
      diesel_gbp_per_litre: overrides.dieselGbpPerLitre,
    },
    results: buildEnergyComparisonRows(
      dataset.vehicles,
      selectedVehicle,
      overrides,
      tariffInput
    ),
  });
}

function assignClamped<T, K extends keyof T>(
  searchParams: URLSearchParams,
  target: T,
  queryKey: string,
  targetKey: K,
  min: number,
  max: number
) {
  const raw = searchParams.get(queryKey);
  if (raw === null) return;
  const parsed = Number(raw);
  if (Number.isFinite(parsed)) {
    target[targetKey] = clampNumber(parsed, min, max, min) as T[K];
  }
}

function assignPencePerLitre(
  searchParams: URLSearchParams,
  target: ScenarioOverrides,
  queryKey: string,
  targetKey: "petrolGbpPerLitre" | "dieselGbpPerLitre"
) {
  const raw = searchParams.get(queryKey);
  if (raw === null) return;
  const parsed = Number(raw);
  if (Number.isFinite(parsed)) {
    target[targetKey] = clampNumber(parsed / 100, 0.5, 5, 1.5);
  }
}
