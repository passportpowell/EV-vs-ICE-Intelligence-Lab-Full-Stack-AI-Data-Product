"use client";

import {
  Activity,
  BatteryCharging,
  Bot,
  Car,
  Database,
  Download,
  Fuel,
  Gauge,
  Info,
  Layers,
  Leaf,
  ListChecks,
  MapPin,
  PlugZap,
  RotateCcw,
  Scale,
  Search,
  Share2,
} from "lucide-react";
import dynamic from "next/dynamic";
import Image from "next/image";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

import { ArchitectureModal } from "@/components/ArchitectureModal";
import { ComparisonResult, DashboardDisclosure } from "@/components/dashboard/ComparisonResult";
import { VehiclePicker } from "@/components/dashboard/VehiclePicker";
import { HeadToHeadTable } from "@/components/dashboard/HeadToHeadTable";
import {
  VehicleFinder,
  type VehiclePick,
  type VehicleSpecRanges,
} from "@/components/VehicleFinder";
import {
  MetricTile,
  NumberField,
  PanelIntro,
  PanelTitle,
  RangeField,
  VehicleTooltip,
} from "@/components/dashboard/primitives";
import {
  costPerMileRange,
  SENSITIVITY,
  bestByCost,
  bestByEmissions,
  calculateFleet,
  scenarioToOverrides,
  summariseByPowertrain,
  weightedElectricityPrice,
} from "@/lib/calculations";
import { buildComparisonCsv } from "@/lib/csv";
import { DEFAULT_REGION, UK_TARIFF_REGIONS } from "@/lib/octopus";
import type { CatalogMatch, ProvenanceReport } from "@/lib/dvla";
import {
  formatDateLabel,
  formatSourceValue,
  labelise,
  money,
  roundForInput,
} from "@/lib/format";
import {
  blendedHomeTariffGbpPerKwh,
  tariffDisplayName,
  tariffRateInputFromTariff,
} from "@/lib/tariffs";
import type {
  AgentResponse,
  FuelPriceSnapshot,
  PortfolioDataset,
  Scenario,
  ScenarioOverrides,
  ScenarioResult,
  TariffRateInput,
  Vehicle,
} from "@/lib/types";
import { vehicleDisplayName } from "@/lib/vehicles";

const ChargingMap = dynamic(() => import("@/components/ChargingMap").then((module) => module.ChargingMap));
const IntelligenceLabPanel = dynamic(() => import("@/components/IntelligenceLabPanel").then((module) => module.IntelligenceLabPanel));

const DASHBOARD_VIEWS = [
  { id: "compare", label: "Compare", icon: Scale, title: "Compare two vehicles", description: "See what each car would cost to own and how its emissions compare." },
  { id: "explore", label: "Explore", icon: Car, title: "Explore the fleet", description: "Rank UK vehicle trims using your driving assumptions." },
  { id: "energy", label: "Energy", icon: PlugZap, title: "Energy and tariffs", description: "Model charging costs, compare energy prices and choose a regional tariff." },
  { id: "charging", label: "Charging", icon: MapPin, title: "Find UK charge points", description: "Search by location, operator or charger power." },
  { id: "lab", label: "Lab", icon: Activity, title: "Intelligence Lab", description: "Ask the dataset or inspect how the models work." },
] as const;

type DashboardView = (typeof DASHBOARD_VIEWS)[number]["id"];

const POWERTRAIN_COLORS: Record<string, string> = {
  EV: "#0f766e",
  "Petrol Hybrid": "#1d4ed8",
  Diesel: "#334155",
  Petrol: "#b45309",
};

const QUICK_PRESETS = [
  {
    id: "uk-average",
    label: "UK Average (7.4k mi · 85% home)",
    miles: 7400,
    years: 4,
    home: 85,
    offPeak: 80,
  },
  {
    id: "fleet",
    label: "Fleet / High-Mileage (18k mi)",
    miles: 18000,
    years: 3,
    home: 60,
    offPeak: 70,
  },
  {
    id: "city",
    label: "City Runabout (4.5k mi · 95% home)",
    miles: 4500,
    years: 6,
    home: 95,
    offPeak: 90,
  },
  {
    id: "public-only",
    label: "Public Charger Only (0% home)",
    miles: 10000,
    years: 4,
    home: 0,
    offPeak: 0,
  },
] as const;

const AGENT_PROMPTS = [
  "Low cost EV for 18,000 miles a year",
  "Cleanest family SUV under 2030 grid",
  "Public charging renter cost comparison",
] as const;

function midpoint(range?: [number, number]): number | null {
  if (!range) return null;
  return Math.round(((range[0] + range[1]) / 2) * 10) / 10;
}

function estimatePickEnergyCost(
  pick: NonNullable<VehiclePick>,
  opts: {
    annualMiles: number;
    blendedEvPencePerKwh: number;
    standingAnnualGbp: number;
    petrolPriceGbp: number;
    dieselPriceGbp: number;
    fallbackEvKwh100km: number;
    fallbackPetrolMpg: number;
    fallbackDieselMpg: number;
  }
): {
  mode: "Electric" | "Petrol" | "Diesel";
  efficiencyLabel: string;
  annualGbp: number;
  pencePerMile: number;
} {
  const km = opts.annualMiles * 1.609344;
  const specs = pick.specs;
  if (pick.powertrain === "EV" || specs?.kwh_per_100km) {
    const eff = midpoint(specs?.kwh_per_100km) ?? opts.fallbackEvKwh100km;
    const annualKwh = (km * eff) / 100;
    const annualGbp =
      annualKwh * (opts.blendedEvPencePerKwh / 100) + opts.standingAnnualGbp;
    return {
      mode: "Electric",
      efficiencyLabel: `${eff} kWh/100km`,
      annualGbp,
      pencePerMile: (annualGbp * 100) / Math.max(opts.annualMiles, 1),
    };
  }
  if (specs?.diesel_mpg_uk && !specs.petrol_mpg_uk) {
    const mpg = midpoint(specs.diesel_mpg_uk) ?? opts.fallbackDieselMpg;
    const litres = (km * (282.481 / Math.max(mpg, 1))) / 100;
    const annualGbp = litres * opts.dieselPriceGbp;
    return {
      mode: "Diesel",
      efficiencyLabel: `${mpg} mpg (UK)`,
      annualGbp,
      pencePerMile: (annualGbp * 100) / Math.max(opts.annualMiles, 1),
    };
  }
  const mpg = midpoint(specs?.petrol_mpg_uk) ?? opts.fallbackPetrolMpg;
  const litres = (km * (282.481 / Math.max(mpg, 1))) / 100;
  const annualGbp = litres * opts.petrolPriceGbp;
  return {
    mode: "Petrol",
    efficiencyLabel: `${mpg} mpg (UK)`,
    annualGbp,
    pencePerMile: (annualGbp * 100) / Math.max(opts.annualMiles, 1),
  };
}

function SpecRanges({ pick }: { pick: NonNullable<VehiclePick> }) {
  const specs: VehicleSpecRanges | undefined = pick.specs;
  if (!specs) {
    return (
      <small className="vehicle-spec-empty">
        Spec ranges not catalogued — enter your own values in the energy panel below.
      </small>
    );
  }
  const chips: Array<{ label: string; value: string }> = [];
  const fmtRange = ([min, max]: [number, number], unit: string) =>
    min === max ? `${min} ${unit}` : `${min}–${max} ${unit}`;
  if (specs.battery_kwh) {
    chips.push({ label: "Battery", value: fmtRange(specs.battery_kwh, "kWh") });
  }
  if (specs.kwh_per_100km) {
    chips.push({
      label: "Efficiency",
      value: fmtRange(specs.kwh_per_100km, "kWh/100km"),
    });
  }
  if (specs.petrol_mpg_uk) {
    chips.push({
      label: "Petrol MPG",
      value: fmtRange(specs.petrol_mpg_uk, "mpg"),
    });
  }
  if (specs.diesel_mpg_uk) {
    chips.push({
      label: "Diesel MPG",
      value: fmtRange(specs.diesel_mpg_uk, "mpg"),
    });
  }
  if (chips.length === 0) return null;
  return (
    <div className="vehicle-spec-chips">
      {chips.map((chip) => (
        <span key={chip.label}>
          <em>{chip.label}</em>
          {chip.value}
        </span>
      ))}
    </div>
  );
}

function breakEvenLabel(row: ScenarioResult): string {
  switch (row.break_even_status) {
    case "cheaper_from_start":
      return "Cheaper from day one";
    case "after_miles":
      return `Cheaper after ${(row.break_even_miles_vs_segment_ice ?? 0).toLocaleString("en-GB")} mi`;
    case "upfront_only":
      return "Cheaper up front, dearer to run";
    case "never":
      return "Never cheaper here";
    default:
      return "No ICE reference";
  }
}

function tariffRegionName(code: string): string {
  return UK_TARIFF_REGIONS.find((region) => region.code === code)?.name ?? code;
}

function rateBasisLabel(basis: string | undefined): string {
  switch (basis) {
    case "time_of_use":
      return "Published time-of-use rates.";
    case "half_hourly_estimate":
      return "Estimate from half-hourly prices.";
    case "dated_reference":
      return "Dated reference.";
    case "fallback_reference":
      return "Reference rate, not live.";
    default:
      return "Flat rate.";
  }
}

function tariffRateSuffix(tariff: {
  off_peak_p_per_kwh: number | null;
  peak_p_per_kwh: number | null;
  unit_rate_p_per_kwh: number | null;
}): string {
  if (
    tariff.off_peak_p_per_kwh !== null &&
    tariff.off_peak_p_per_kwh !== tariff.peak_p_per_kwh
  ) {
    return ` (${tariff.off_peak_p_per_kwh.toFixed(1)}p off-peak)`;
  }
  if (tariff.unit_rate_p_per_kwh !== null) {
    return ` (${tariff.unit_rate_p_per_kwh.toFixed(1)}p)`;
  }
  return " (multi-rate)";
}

type DashboardProps = {
  data: PortfolioDataset;
};

type SortKey = "cost_per_mile" | "co2" | "price" | "breakeven";

export function Dashboard({ data }: DashboardProps) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const viewInfo = DASHBOARD_VIEWS.find(({ id }) => id === searchParams.get("view")) ?? DASHBOARD_VIEWS[0];
  const view = viewInfo.id;

  function viewHref(nextView: DashboardView) {
    const params = new URLSearchParams(searchParams);
    if (nextView === "compare") params.delete("view");
    else params.set("view", nextView);
    const query = params.toString();
    return query ? `${pathname}?${query}` : pathname;
  }

  const defaultScenario =
    data.scenarios.find((s) => s.scenario_id === "mixed_household") ??
    data.scenarios[0];
  const defaultTariff =
    data.ev_tariffs.find((t) => t.tariff_id === "intelligent-octopus-go") ??
    data.ev_tariffs[0];
  const defaultTariffInput: TariffRateInput = defaultTariff
    ? tariffRateInputFromTariff(defaultTariff)
    : {
        offPeakPPerKwh: 8,
        peakPPerKwh: 33.5,
        offPeakSharePct: 90,
        standingChargePPerDay: 57.21,
        standingChargeAllocationPct: 100,
      };

  const [scenario, setScenario] = useState<Scenario>(defaultScenario);
  const [segment, setSegment] = useState("all");
  const [scatterPowertrain, setScatterPowertrain] = useState<string>("all");
  const [annualMiles, setAnnualMiles] = useState(defaultScenario.annual_miles);
  const [ownershipYears, setOwnershipYears] = useState(
    defaultScenario.ownership_years
  );
  const [homeShare, setHomeShare] = useState(
    defaultScenario.home_charging_share_pct
  );
  const [selectedTariffId, setSelectedTariffId] = useState(
    defaultTariff?.tariff_id ?? "custom"
  );
  const [offPeakRateP, setOffPeakRateP] = useState(
    defaultTariffInput.offPeakPPerKwh
  );
  const [peakRateP, setPeakRateP] = useState(defaultTariffInput.peakPPerKwh);
  const [offPeakShare, setOffPeakShare] = useState(
    defaultTariffInput.offPeakSharePct
  );
  const [standingChargeP, setStandingChargeP] = useState(
    defaultTariffInput.standingChargePPerDay
  );
  const [standingAllocation, setStandingAllocation] = useState(
    defaultTariffInput.standingChargeAllocationPct
  );
  const [petrolPrice, setPetrolPrice] = useState(
    defaultScenario.petrol_gbp_per_litre
  );
  const [dieselPrice, setDieselPrice] = useState(
    defaultScenario.diesel_gbp_per_litre
  );
  const [fuelSnapshot, setFuelSnapshot] = useState<FuelPriceSnapshot | null>(
    null
  );

  const [evBatteryKwh, setEvBatteryKwh] = useState(60);
  const [evEfficiencyKwh100km, setEvEfficiencyKwh100km] = useState(17);
  const [petrolMpgUk, setPetrolMpgUk] = useState(45);
  const [dieselMpgUk, setDieselMpgUk] = useState(55);
  const [chargerKw, setChargerKw] = useState(7);

  const [carbonSnapshot, setCarbonSnapshot] = useState<{
    forecast_gco2_per_kwh: number;
    actual_gco2_per_kwh: number | null;
    index: string;
    from: string;
    to: string;
    generation_mix: Array<{ fuel: string; percentage: number }>;
    source_name: string;
    source_url: string;
    stale: boolean;
  } | null>(null);

  type LiveOctopusTariff = {
    product_code: string;
    display_name: string;
    unit_rate_p_per_kwh: number | null;
    off_peak_p_per_kwh: number | null;
    peak_p_per_kwh: number | null;
    standing_charge_p_per_day: number | null;
    rate_basis?: string;
    rate_note?: string;
    rates_observed_at?: string | null;
    is_green: boolean;
    description: string;
    source_url: string;
  };
  const [tariffRegion, setTariffRegion] = useState(DEFAULT_REGION);
  const [liveTariffs, setLiveTariffs] = useState<LiveOctopusTariff[]>([]);
  const [liveTariffsStale, setLiveTariffsStale] = useState(false);
  const selectedLiveTariff = liveTariffs.find(
    (tariff) => `live:${tariff.product_code}` === selectedTariffId
  );

  const [agentDraft, setAgentDraft] = useState("");
  const [agentQuestion, setAgentQuestion] = useState("");
  const [agentUseLiveOverrides, setAgentUseLiveOverrides] = useState(true);
  const [isArchModalOpen, setIsArchModalOpen] = useState(false);
  const [selectedVehicleId, setSelectedVehicleId] = useState(
    data.vehicles[0]?.id ?? ""
  );
  const [yourVehicle, setYourVehicle] = useState<VehiclePick>(null);
  const [comparedVehicles, setComparedVehicles] = useState<VehiclePick[]>([
    null,
    null,
    null,
  ]);
  const [appliedSpecsNotice, setAppliedSpecsNotice] = useState<string | null>(
    null
  );

  // Ranked table state
  const [tableSearch, setTableSearch] = useState("");
  const [tablePowertrain, setTablePowertrain] = useState("all");
  const [tableSort, setTableSort] = useState<SortKey>("cost_per_mile");
  const [showAllRows, setShowAllRows] = useState(false);

  const [registration, setRegistration] = useState("");
  const [importResult, setImportResult] = useState<string | null>(null);
  const [provenanceReport, setProvenanceReport] =
    useState<ProvenanceReport | null>(null);
  const [matchResults, setMatchResults] = useState<CatalogMatch[]>([]);
  const [shareStatus, setShareStatus] = useState<"idle" | "copied" | "failed">(
    "idle"
  );

  function setComparedAt(slot: number, pick: VehiclePick) {
    setComparedVehicles((prev) => {
      const next = [...prev];
      next[slot] = pick;
      return next;
    });
  }

  function applySpecsToCalculator(pick: NonNullable<VehiclePick>) {
    const specs = pick.specs;
    if (!specs) return;
    const applied: string[] = [];
    const bat = midpoint(specs.battery_kwh);
    const kwh = midpoint(specs.kwh_per_100km);
    const petrol = midpoint(specs.petrol_mpg_uk);
    const diesel = midpoint(specs.diesel_mpg_uk);
    if (bat !== null) {
      setEvBatteryKwh(Math.round(bat));
      applied.push(`${Math.round(bat)} kWh battery`);
    }
    if (kwh !== null) {
      setEvEfficiencyKwh100km(kwh);
      applied.push(`${kwh} kWh/100km`);
    }
    if (petrol !== null) {
      setPetrolMpgUk(Math.round(petrol));
      applied.push(`${Math.round(petrol)} mpg petrol`);
    }
    if (diesel !== null) {
      setDieselMpgUk(Math.round(diesel));
      applied.push(`${Math.round(diesel)} mpg diesel`);
    }
    if (applied.length > 0) {
      setAppliedSpecsNotice(
        `Applied ${pick.year} ${pick.make} ${pick.model} midpoint specs (${applied.join(", ")}) to the calculator.`
      );
    }
  }

  function handleYourVehicleChange(next: VehiclePick) {
    setYourVehicle(next);
    if (next?.specs) {
      applySpecsToCalculator(next);
    }
  }

  const selectedTariff = useMemo(
    () => data.ev_tariffs.find((t) => t.tariff_id === selectedTariffId),
    [data.ev_tariffs, selectedTariffId]
  );

  const tariffInput: TariffRateInput = useMemo(
    () => ({
      offPeakPPerKwh: offPeakRateP,
      peakPPerKwh: peakRateP,
      offPeakSharePct: offPeakShare,
      standingChargePPerDay: standingChargeP,
      standingChargeAllocationPct: standingAllocation,
    }),
    [offPeakRateP, offPeakShare, peakRateP, standingAllocation, standingChargeP]
  );

  const effectiveHomeElectricity = useMemo(
    () => blendedHomeTariffGbpPerKwh(tariffInput),
    [tariffInput]
  );

  const overrides: ScenarioOverrides = useMemo(
    () => ({
      ...scenarioToOverrides(scenario),
      annualMiles,
      ownershipYears,
      homeChargingSharePct: homeShare,
      homeElectricityGbpPerKwh: effectiveHomeElectricity,
      petrolGbpPerLitre: petrolPrice,
      dieselGbpPerLitre: dieselPrice,
      evStandingChargeGbpPerDay: standingChargeP / 100,
      standingChargeAllocationPct: standingAllocation,
    }),
    [
      annualMiles,
      dieselPrice,
      effectiveHomeElectricity,
      homeShare,
      ownershipYears,
      petrolPrice,
      scenario,
      standingAllocation,
      standingChargeP,
    ]
  );

  // Hydrate URL query parameters once after mount so SSR and first client pass match.
  const [hydrated, setHydrated] = useState(false);
  const [headToHeadIds, setHeadToHeadIds] = useState<[string, string]>(["", ""]);
  /* eslint-disable react-hooks/set-state-in-effect, react-hooks/exhaustive-deps */
  useEffect(() => {
    const scenarioId = searchParams.get("scenario");
    const nextScenario = scenarioId
      ? data.scenarios.find((s) => s.scenario_id === scenarioId)
      : undefined;
    if (nextScenario) {
      setScenario(nextScenario);
      setAnnualMiles(nextScenario.annual_miles);
      setOwnershipYears(nextScenario.ownership_years);
      setHomeShare(nextScenario.home_charging_share_pct);
      setPetrolPrice(nextScenario.petrol_gbp_per_litre);
      setDieselPrice(nextScenario.diesel_gbp_per_litre);
    }
    const seg = searchParams.get("segment");
    if (seg) setSegment(seg);

    const veh = searchParams.get("vehicle");
    if (veh && data.vehicles.some((v) => v.id === veh)) {
      setSelectedVehicleId(veh);
    }

    const tariffId = searchParams.get("tariff");
    if (tariffId) {
      const matchedTariff = data.ev_tariffs.find((t) => t.tariff_id === tariffId);
      if (matchedTariff) {
        const nextInput = tariffRateInputFromTariff(matchedTariff);
        setSelectedTariffId(tariffId);
        setOffPeakRateP(nextInput.offPeakPPerKwh);
        setPeakRateP(nextInput.peakPPerKwh);
        setOffPeakShare(nextInput.offPeakSharePct);
        setStandingChargeP(nextInput.standingChargePPerDay);
        setStandingAllocation(nextInput.standingChargeAllocationPct);
      }
    }

    const numParam = (key: string, min: number, max: number) => {
      const raw = searchParams.get(key);
      if (raw === null) return null;
      const parsed = Number(raw);
      return Number.isFinite(parsed)
        ? Math.min(Math.max(parsed, min), max)
        : null;
    };
    const miles = numParam("miles", 1000, 50000);
    if (miles !== null) setAnnualMiles(miles);
    const years = numParam("years", 1, 15);
    if (years !== null) setOwnershipYears(years);
    const home = numParam("home", 0, 100);
    if (home !== null) setHomeShare(home);
    const offpeak = numParam("offpeak", 0, 100);
    if (offpeak !== null) setOffPeakShare(offpeak);

    const validTrim = (id: string | null) => data.vehicles.some((vehicle) => vehicle.id === id) ? id ?? "" : "";
    setHeadToHeadIds([validTrim(searchParams.get("a") ?? veh), validTrim(searchParams.get("b"))]);
    setHydrated(true);
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect, react-hooks/exhaustive-deps */

  // Sync interactive controls to URL so Share captures sliders and presets faithfully.
  useEffect(() => {
    if (!hydrated) return;
    const params = new URLSearchParams();
    if (view !== "compare") params.set("view", view);
    if (headToHeadIds[0]) params.set("a", headToHeadIds[0]);
    if (headToHeadIds[1]) params.set("b", headToHeadIds[1]);
    if (scenario.scenario_id !== "mixed_household") {
      params.set("scenario", scenario.scenario_id);
    }
    if (segment !== "all") {
      params.set("segment", segment);
    }
    if (selectedVehicleId && selectedVehicleId !== data.vehicles[0]?.id) {
      params.set("vehicle", selectedVehicleId);
    }
    if (selectedTariffId && selectedTariffId !== "intelligent-octopus-go") {
      params.set("tariff", selectedTariffId);
    }
    if (annualMiles !== scenario.annual_miles) {
      params.set("miles", String(annualMiles));
    }
    if (ownershipYears !== scenario.ownership_years) {
      params.set("years", String(ownershipYears));
    }
    if (homeShare !== scenario.home_charging_share_pct) {
      params.set("home", String(homeShare));
    }
    const baseOffPeak =
      selectedTariff?.tariff_category === "smart_charging_add_on" ? 100 : 90;
    if (offPeakShare !== baseOffPeak) {
      params.set("offpeak", String(offPeakShare));
    }

    const next = params.toString();
    const current = searchParams.toString();
    if (next !== current) {
      router.replace(`${pathname}${next ? `?${next}` : ""}`, {
        scroll: false,
      });
    }
  }, [
    annualMiles,
    data.vehicles,
    headToHeadIds,
    hydrated,
    homeShare,
    offPeakShare,
    ownershipYears,
    pathname,
    router,
    scenario.annual_miles,
    scenario.home_charging_share_pct,
    scenario.ownership_years,
    scenario.scenario_id,
    searchParams,
    segment,
    selectedTariff?.tariff_category,
    selectedTariffId,
    selectedVehicleId,
    view,
  ]);

  useEffect(() => {
    let active = true;
    fetch("/api/prices/fuel", { cache: "no-store" })
      .then((response) => response.json())
      .then((payload: FuelPriceSnapshot) => {
        if (!active) return;
        setFuelSnapshot(payload);
        if (
          Number.isFinite(payload.petrol_gbp_per_litre) &&
          Number.isFinite(payload.diesel_gbp_per_litre)
        ) {
          setPetrolPrice(payload.petrol_gbp_per_litre);
          setDieselPrice(payload.diesel_gbp_per_litre);
        }
      })
      .catch(() => {
        if (active) setFuelSnapshot(null);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    if (view !== "energy") return;
    fetch(`/api/prices/electricity?region=${tariffRegion}`, { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (!active || !payload) return;
        setLiveTariffs(payload.tariffs ?? []);
        setLiveTariffsStale(Boolean(payload.stale));
      })
      .catch(() => {
        if (active) {
          setLiveTariffs([]);
          setLiveTariffsStale(true);
        }
      });
    return () => {
      active = false;
    };
  }, [tariffRegion, view]);

  useEffect(() => {
    let active = true;
    if (view !== "explore") return;
    fetch("/api/prices/carbon-intensity", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (active && payload) setCarbonSnapshot(payload);
      })
      .catch(() => {
        if (active) setCarbonSnapshot(null);
      });
    return () => {
      active = false;
    };
  }, [view]);

  const allRows = useMemo(
    () => calculateFleet(data.vehicles, overrides, scenario.scenario_id),
    [data.vehicles, overrides, scenario.scenario_id]
  );

  const segmentRows = useMemo(
    () =>
      allRows
        .filter((row) => (segment === "all" ? true : row.segment === segment))
        .sort((a, b) => a.total_cost_per_mile_gbp - b.total_cost_per_mile_gbp),
    [allRows, segment]
  );

  const scatterRows = useMemo(
    () =>
      segmentRows.filter((r) =>
        scatterPowertrain === "all" ? true : r.powertrain === scatterPowertrain
      ),
    [scatterPowertrain, segmentRows]
  );

  const powertrainSummary = useMemo(
    () => summariseByPowertrain(segmentRows),
    [segmentRows]
  );

  const vehiclePriceMap = useMemo(
    () => new Map(data.vehicles.map((v) => [v.id, v.purchase_price_gbp])),
    [data.vehicles]
  );

  const rankedTableRows = useMemo(() => {
    const q = tableSearch.trim().toLowerCase();
    const filtered = segmentRows.filter((row) => {
      if (tablePowertrain !== "all" && row.powertrain !== tablePowertrain) {
        return false;
      }
      if (!q) return true;
      return `${row.make} ${row.model} ${row.trim} ${row.segment} ${row.powertrain}`
        .toLowerCase()
        .includes(q);
    });

    return [...filtered].sort((a, b) => {
      if (tableSort === "co2") {
        return a.lifecycle_tonnes_co2e - b.lifecycle_tonnes_co2e;
      }
      if (tableSort === "price") {
        return (
          (vehiclePriceMap.get(a.vehicle_id) ?? 0) -
          (vehiclePriceMap.get(b.vehicle_id) ?? 0)
        );
      }
      if (tableSort === "breakeven") {
        const ae = a.break_even_miles_vs_segment_ice ?? Number.POSITIVE_INFINITY;
        const be = b.break_even_miles_vs_segment_ice ?? Number.POSITIVE_INFINITY;
        return ae - be;
      }
      return a.total_cost_per_mile_gbp - b.total_cost_per_mile_gbp;
    });
  }, [segmentRows, tablePowertrain, tableSearch, tableSort, vehiclePriceMap]);

  const visibleTableRows = showAllRows
    ? rankedTableRows
    : rankedTableRows.slice(0, 12);

  const selectedScenarioRow = useMemo(
    () =>
      allRows.find((r) => r.vehicle_id === selectedVehicleId) ?? segmentRows[0],
    [allRows, segmentRows, selectedVehicleId]
  );

  const cheapest = bestByCost(segmentRows);
  const cleanest = bestByEmissions(segmentRows);
  const segments = useMemo(
    () => [
      "all",
      ...Array.from(new Set(data.vehicles.map((vehicle) => vehicle.segment))),
    ],
    [data.vehicles]
  );

  const headToHead = useMemo(() => {
    const byId = new Map(allRows.map((row) => [row.vehicle_id, row]));
    const defaultEv = byId.get("mg4-ev-long-range") ?? allRows.find((row) => row.fuel_type === "electric");
    const defaultIce = byId.get("volkswagen-golf-etsi") ?? allRows.find((row) => row.fuel_type !== "electric");
    const first = byId.get(headToHeadIds[0]) ?? defaultEv ?? allRows[0];
    const second = byId.get(headToHeadIds[1]) ?? (first?.fuel_type === "electric" ? defaultIce : defaultEv) ?? allRows[1];
    return first && second ? ([first, second] as const) : null;
  }, [allRows, headToHeadIds]);

  const [agentResult, setAgentResult] = useState<AgentResponse | null>(null);
  useEffect(() => {
    if (!agentQuestion) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch("/api/agent", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          q: agentQuestion,
          overrides: agentUseLiveOverrides ? overrides : undefined,
        }),
        signal: controller.signal,
      })
        .then((response) => (response.ok ? response.json() : null))
        .then((payload: AgentResponse | null) => setAgentResult(payload))
        .catch(() => {
          if (!controller.signal.aborted) setAgentResult(null);
        });
    }, 250);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [agentQuestion, agentUseLiveOverrides, overrides]);

  const selectedCatalogVehicle = (
    data.vehicles.find((vehicle) => vehicle.id === selectedVehicleId) ??
    data.vehicles[0]
  ) as Vehicle;
  const tariffSourceLabel = selectedTariff
    ? `${selectedTariff.source_name}, ${formatDateLabel(selectedTariff.source_date)}`
    : "User input";

  const energyCostBreakdown = useMemo(() => {
    const safeMiles = Math.max(annualMiles, 1);
    const km = safeMiles * 1.609344;
    const blendedPerKwhP =
      (offPeakShare / 100) * offPeakRateP +
      (1 - offPeakShare / 100) * peakRateP;
    const blendedPerKwhGbp = blendedPerKwhP / 100;
    const standingAnnualGbp =
      (standingChargeP * 365 * (standingAllocation / 100)) / 100;

    const annualKwh = (km * evEfficiencyKwh100km) / 100;
    const evCost = annualKwh * blendedPerKwhGbp + standingAnnualGbp;

    const petrolL100km = 282.481 / Math.max(petrolMpgUk, 1);
    const dieselL100km = 282.481 / Math.max(dieselMpgUk, 1);
    const annualPetrolL = (km * petrolL100km) / 100;
    const annualDieselL = (km * dieselL100km) / 100;
    const petrolCost = annualPetrolL * petrolPrice;
    const dieselCost = annualDieselL * dieselPrice;

    return {
      blendedPerKwhP,
      ev: {
        annualGbp: evCost,
        annualKwh,
        pencePerMile: (evCost * 100) / safeMiles,
        standingAnnualGbp,
      },
      petrol: {
        annualGbp: petrolCost,
        annualLitres: annualPetrolL,
        pencePerMile: (petrolCost * 100) / safeMiles,
      },
      diesel: {
        annualGbp: dieselCost,
        annualLitres: annualDieselL,
        pencePerMile: (dieselCost * 100) / safeMiles,
      },
    };
  }, [
    annualMiles,
    dieselMpgUk,
    dieselPrice,
    evEfficiencyKwh100km,
    offPeakRateP,
    offPeakShare,
    peakRateP,
    petrolMpgUk,
    petrolPrice,
    standingAllocation,
    standingChargeP,
  ]);

  const sideBySidePicks = useMemo(() => {
    const allPicks = [yourVehicle, ...comparedVehicles].filter(
      (p): p is NonNullable<VehiclePick> => Boolean(p)
    );
    return allPicks.map((pick, idx) => ({
      slotLabel: idx === 0 && yourVehicle ? "Your vehicle" : `Alternative ${idx + (yourVehicle ? 0 : 1)}`,
      pick,
      estimate: estimatePickEnergyCost(pick, {
        annualMiles,
        blendedEvPencePerKwh: energyCostBreakdown.blendedPerKwhP,
        standingAnnualGbp: energyCostBreakdown.ev.standingAnnualGbp,
        petrolPriceGbp: petrolPrice,
        dieselPriceGbp: dieselPrice,
        fallbackEvKwh100km: evEfficiencyKwh100km,
        fallbackPetrolMpg: petrolMpgUk,
        fallbackDieselMpg: dieselMpgUk,
      }),
    }));
  }, [
    annualMiles,
    comparedVehicles,
    dieselMpgUk,
    dieselPrice,
    energyCostBreakdown.blendedPerKwhP,
    energyCostBreakdown.ev.standingAnnualGbp,
    evEfficiencyKwh100km,
    petrolMpgUk,
    petrolPrice,
    yourVehicle,
  ]);

  const chargeTimeHours = useMemo(() => {
    const fullEvFraction = chargerKw >= 50 ? 0.8 : 1;
    return (evBatteryKwh * fullEvFraction) / Math.max(chargerKw, 0.1);
  }, [chargerKw, evBatteryKwh]);

  const annualCostSavings = useMemo(() => {
    const ev = energyCostBreakdown.ev.annualGbp;
    const petrol = energyCostBreakdown.petrol.annualGbp;
    const diesel = energyCostBreakdown.diesel.annualGbp;
    const dearestIce = Math.max(petrol, diesel);
    return {
      saving: dearestIce - ev,
      dearestPowertrain: petrol >= diesel ? "petrol" : "diesel",
    };
  }, [energyCostBreakdown]);

  function applyScenario(nextScenarioId: string) {
    const nextScenario =
      data.scenarios.find((item) => item.scenario_id === nextScenarioId) ??
      defaultScenario;
    setScenario(nextScenario);
    setAnnualMiles(nextScenario.annual_miles);
    setOwnershipYears(nextScenario.ownership_years);
    setHomeShare(nextScenario.home_charging_share_pct);
    setPetrolPrice(
      fuelSnapshot?.petrol_gbp_per_litre ?? nextScenario.petrol_gbp_per_litre
    );
    setDieselPrice(
      fuelSnapshot?.diesel_gbp_per_litre ?? nextScenario.diesel_gbp_per_litre
    );
  }

  function resetAllControls() {
    applyScenario("mixed_household");
    setSegment("all");
    setScatterPowertrain("all");
    applyTariff("intelligent-octopus-go");
  }

  function applyTariff(nextTariffId: string) {
    setSelectedTariffId(nextTariffId);
    const nextTariff = data.ev_tariffs.find(
      (tariff) => tariff.tariff_id === nextTariffId
    );
    if (nextTariff) {
      const nextInput = tariffRateInputFromTariff(nextTariff);
      setOffPeakRateP(nextInput.offPeakPPerKwh);
      setPeakRateP(nextInput.peakPPerKwh);
      setOffPeakShare(nextInput.offPeakSharePct);
      setStandingChargeP(nextInput.standingChargePPerDay);
      setStandingAllocation(nextInput.standingChargeAllocationPct);
      return;
    }

    const liveTariff = liveTariffs.find(
      (tariff) => `live:${tariff.product_code}` === nextTariffId
    );
    if (liveTariff) {
      const offPeak =
        liveTariff.off_peak_p_per_kwh ??
        liveTariff.unit_rate_p_per_kwh ??
        offPeakRateP;
      const peak =
        liveTariff.peak_p_per_kwh ??
        liveTariff.unit_rate_p_per_kwh ??
        peakRateP;
      const isDualRate =
        liveTariff.off_peak_p_per_kwh !== null &&
        liveTariff.off_peak_p_per_kwh !== liveTariff.peak_p_per_kwh;
      setOffPeakRateP(offPeak);
      setPeakRateP(peak);
      setOffPeakShare(isDualRate ? 90 : 0);
      setStandingChargeP(
        liveTariff.standing_charge_p_per_day ?? standingChargeP
      );
      setStandingAllocation(100);
    }
  }

  function askAgent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAgentQuestion(agentDraft);
  }

  async function importDvlaVehicle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setImportResult("Importing registration data…");
    setProvenanceReport(null);
    setMatchResults([]);

    try {
      const response = await fetch("/api/import/dvla", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          registration,
          vehicleId: selectedCatalogVehicle.id,
          model: selectedCatalogVehicle.model,
          trim: selectedCatalogVehicle.trim,
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        setImportResult(
          [payload.error, payload.next_step].filter(Boolean).join(" ")
        );
        return;
      }
      setProvenanceReport(payload.provenance);
      setMatchResults(payload.matches ?? []);
      setImportResult(
        `${payload.vehicle.make || "Vehicle"} ${payload.vehicle.model_year ?? ""} ${payload.vehicle.fuel_type ?? ""} CO2 ${payload.vehicle.co2_g_per_km ?? "n/a"} g/km. ${payload.provenance.summary}`
      );
    } catch {
      setImportResult("Vehicle import failed before the request completed.");
    }
  }

  async function copyScenarioLink() {
    if (typeof window === "undefined") return;
    const url = window.location.href;
    let copied = false;
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(url);
        copied = true;
      }
    } catch {
      copied = false;
    }

    if (!copied) {
      try {
        const input = document.createElement("input");
        input.value = url;
        input.style.position = "fixed";
        input.style.opacity = "0";
        document.body.appendChild(input);
        input.select();
        copied = document.execCommand("copy");
        document.body.removeChild(input);
      } catch {
        copied = false;
      }
    }

    setShareStatus(copied ? "copied" : "failed");
    setTimeout(() => setShareStatus("idle"), 2400);
  }

  function exportComparisonCsv() {
    const csvContent = buildComparisonCsv(rankedTableRows, data.vehicles);
    const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.setAttribute(
      "download",
      `ev-vs-ice-${scenario.scenario_id}-${new Date().toISOString().slice(0, 10)}.csv`
    );
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  return (
    <main className="dashboard-shell dashboard-app" id="main-content">
      <div className="dashboard-masthead">
        <Link className="dashboard-brand" href="/">
          <Image src="/icon.svg" alt="" width={34} height={34} />
          <span>EV vs ICE Intelligence Lab</span>
        </Link>
        <div className="dashboard-utilities">
          <Link href="/vehicles">Vehicle catalog</Link>
          <Link href="/api/docs">API reference</Link>
        </div>
      </div>

      <nav className="dashboard-navigation" aria-label="Dashboard views">
        {DASHBOARD_VIEWS.map(({ id, label, icon: Icon }) => (
          <Link
            key={id}
            href={viewHref(id)}
            scroll={false}
            prefetch={false}
            aria-current={view === id ? "page" : undefined}
          >
            <Icon size={17} aria-hidden="true" />
            {label}
          </Link>
        ))}
      </nav>

      {view !== "compare" && headToHead ? (
        <aside className="dashboard-pair-strip" aria-label="Current comparison">
          <span><strong>A</strong> {vehicleDisplayName(headToHead[0])}</span>
          <span><strong>B</strong> {vehicleDisplayName(headToHead[1])}</span>
          <Link href={viewHref("compare")} scroll={false}>Change vehicles</Link>
        </aside>
      ) : null}

      <header className="dashboard-view-heading">
        <div>
          <h1>{viewInfo.title}</h1>
          <p>{viewInfo.description}</p>
          {view === "compare" || view === "explore" || view === "lab" ? (
            <p className="dashboard-data-date">
              Curated UK catalogue: {data.vehicles.length} trims · built <time dateTime={data.generated_at}>{formatDateLabel(data.generated_at)}</time>
            </p>
          ) : null}
        </div>
        {view === "compare" ? (
          <button className="dashboard-action" type="button" onClick={() => void copyScenarioLink()}>
            <Share2 size={16} aria-hidden="true" />
            {shareStatus === "copied" ? "Link copied" : shareStatus === "failed" ? "Copy from address bar" : "Share comparison"}
          </button>
        ) : null}
        {view === "explore" ? (
          <button className="dashboard-action" type="button" onClick={exportComparisonCsv}>
            <Download size={16} aria-hidden="true" /> Export CSV
          </button>
        ) : null}
      </header>

      {view === "compare" ? (
        <>
          <div className="comparison-grid">
            <section className="comparison-inputs comparison-pickers" aria-label="Vehicles to compare">
              <div className="head-to-head-pickers">
                {([0, 1] as const).map((slot) => (
                  <VehiclePicker
                    key={slot}
                    label={slot === 0 ? "Vehicle A" : "Vehicle B"}
                    vehicles={data.vehicles}
                    selected={data.vehicles.find((vehicle) => vehicle.id === headToHead?.[slot].vehicle_id)}
                    onSelect={(id) => setHeadToHeadIds(slot === 0
                      ? [id, headToHead?.[1].vehicle_id ?? ""]
                      : [headToHead?.[0].vehicle_id ?? "", id])}
                  />
                ))}
              </div>
            </section>
            {headToHead ? <ComparisonResult rows={headToHead} ownershipYears={ownershipYears} /> : null}
            <section className="comparison-inputs comparison-usage" aria-label="Driving assumptions">
              <label className="control-field">
                <span id="comparison-scenario-label">Scenario</span>
                <select
                  name="scenario"
                  aria-labelledby="comparison-scenario-label"
                  value={scenario.scenario_id}
                  onChange={(event) => applyScenario(event.target.value)}
                >
                  {data.scenarios.map((item) => (
                    <option key={item.scenario_id} value={item.scenario_id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
              <RangeField
                label="Annual miles"
                name="annualMiles"
                value={annualMiles}
                min={3000}
                max={30000}
                step={500}
                suffix=" mi"
                onChange={setAnnualMiles}
              />
              <RangeField
                label="Ownership period"
                name="ownershipYears"
                value={ownershipYears}
                min={2}
                max={10}
                step={1}
                suffix=" yr"
                onChange={setOwnershipYears}
              />
              <RangeField
                label="Home charging"
                name="homeShare"
                value={homeShare}
                min={0}
                max={100}
                step={1}
                suffix="%"
                onChange={setHomeShare}
              />
            </section>
          </div>

          <div className="dashboard-disclosures">
            {headToHead ? (
              <DashboardDisclosure title="Cost and emissions breakdown">
                <div className="head-to-head">
                  <HeadToHeadTable rows={headToHead} ownershipYears={ownershipYears} />
                </div>
              </DashboardDisclosure>
            ) : null}
            <DashboardDisclosure title="More assumptions and presets">
              <div className="comparison-extras">
                <RangeField
                  label="Cheap-rate charge"
                  name="offPeakShare"
                  value={offPeakShare}
                  min={0}
                  max={100}
                  step={1}
                  suffix="%"
                  onChange={(value) => {
                    setSelectedTariffId("custom");
                    setOffPeakShare(value);
                  }}
                />
                <div className="driver-archetype-bar" role="group" aria-label="Driver profile presets">
                  {QUICK_PRESETS.map((preset) => {
                    const isActive =
                      annualMiles === preset.miles &&
                      ownershipYears === preset.years &&
                      homeShare === preset.home &&
                      offPeakShare === preset.offPeak;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        aria-pressed={isActive}
                        className={isActive ? "archetype-btn active" : "archetype-btn"}
                        onClick={() => {
                          setAnnualMiles(preset.miles);
                          setOwnershipYears(preset.years);
                          setHomeShare(preset.home);
                          setOffPeakShare(preset.offPeak);
                        }}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                  <button
                    type="button"
                    className="archetype-reset-btn"
                    onClick={resetAllControls}
                    title="Reset scenario, sliders, and tariff to defaults"
                  >
                    <RotateCcw size={13} aria-hidden="true" />
                    <span>Reset</span>
                  </button>
                </div>
                <Link href={viewHref("energy")} scroll={false}>Edit energy prices and tariff</Link>
              </div>
            </DashboardDisclosure>
            <DashboardDisclosure title="Sources and methodology">
              <aside className="model-boundaries" aria-label="What the results include">
                <div>
                  <h2>Cost per mile includes</h2>
                  <p>
                    Depreciation, energy or fuel, and maintenance over{" "}
                    {ownershipYears} years. It excludes insurance, VED, finance, charger
                    installation and, unless you allocate it, the home standing charge.
                  </p>
                </div>
                <div>
                  <h2>Lifecycle CO₂e includes</h2>
                  <p>
                    Manufacturing (including the battery) plus use: grid electricity for
                    EVs, tailpipe emissions with a ×{data.assumptions?.ice_upstream_multiplier ?? 1.18}{" "}
                    fuel-supply uplift for petrol and diesel. End-of-life is excluded.
                  </p>
                </div>
                <div>
                  <h2>Sources and uncertainty</h2>
                  <p>
                    Vehicle prices, efficiency and depreciation are curated estimates.
                    Fuel, grid and tariff inputs are dated sources. Ranges vary
                    depreciation by ±{SENSITIVITY.depreciationPct}% and energy prices by
                    ±{SENSITIVITY.energyPricePct}%.
                  </p>
                </div>
              </aside>
            </DashboardDisclosure>
          </div>
        </>
      ) : null}

      {view === "explore" ? (
        <div className="dashboard-detail-stack">
          <nav className="segment-tabs" aria-label="Vehicle segment">
            {segments.map((item) => (
              <button
                className={segment === item ? "active" : ""}
                aria-pressed={segment === item}
                key={item}
                onClick={() => setSegment(item)}
                type="button"
              >
                {item === "all" ? "All segments" : labelise(item)}
              </button>
            ))}
          </nav>
          <article className="panel panel-full">
            <PanelTitle
              icon={<ListChecks size={18} aria-hidden="true" />}
              title="Vehicle rankings"
              actions={
                <span className="table-count-badge">
                  {rankedTableRows.length} trims
                </span>
              }
            />
            <PanelIntro>
              Full ownership economics combining depreciation, energy/fuel, maintenance, and break-even mileage against the lowest-cost ICE in the same segment.
            </PanelIntro>
            <div className="table-toolbar">
              <label className="table-search-field">
                <span className="sr-only">Filter ranked vehicles</span>
                <input
                  type="search"
                  name="rankedVehicleSearch"
                  autoComplete="off"
                  value={tableSearch}
                  onChange={(e) => setTableSearch(e.target.value)}
                  placeholder="Search ranked trims by make, model, or segment…"
                />
              </label>
              <label className="table-select-field">
                <span>Powertrain</span>
                <select
                  name="tablePowertrain"
                  value={tablePowertrain}
                  onChange={(e) => setTablePowertrain(e.target.value)}
                >
                  <option value="all">All</option>
                  <option value="EV">EV</option>
                  <option value="Petrol Hybrid">Petrol Hybrid</option>
                  <option value="Petrol">Petrol</option>
                  <option value="Diesel">Diesel</option>
                </select>
              </label>
              <label className="table-select-field">
                <span>Sort by</span>
                <select
                  name="tableSort"
                  value={tableSort}
                  onChange={(e) => setTableSort(e.target.value as SortKey)}
                >
                  <option value="cost_per_mile">Lowest £/mile</option>
                  <option value="co2">Lowest lifecycle CO₂e</option>
                  <option value="price">Lowest list price</option>
                  <option value="breakeven">Fastest EV break-even</option>
                </select>
              </label>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Vehicle &amp; Trim</th>
                    <th>Powertrain</th>
                    <th>List price</th>
                    <th>Energy / yr</th>
                    <th>Depreciation</th>
                    <th>Total £/mile</th>
                    <th>Lifecycle CO₂e</th>
                    <th>Break-even vs ICE</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleTableRows.map((row) => {
                    const isSelected = row.vehicle_id === selectedVehicleId;
                    const price = vehiclePriceMap.get(row.vehicle_id);
                    return (
                      <tr
                        key={row.vehicle_id}
                        className={isSelected ? "selected-table-row" : undefined}
                      >
                        <td>
                          <div className="table-vehicle-cell">
                            <button
                              type="button"
                              className="table-select-btn"
                              onClick={() => setSelectedVehicleId(row.vehicle_id)}
                              aria-pressed={isSelected}
                            >
                              <strong>{vehicleDisplayName(row)}</strong>
                              <span>
                                {row.model_year} · {labelise(row.segment)}
                              </span>
                            </button>
                            <Link
                              className="table-detail-link"
                              href={`/vehicles/${row.vehicle_id}`}
                            >
                              Specs &rarr;
                            </Link>
                          </div>
                        </td>
                        <td>
                          <span
                            className="powertrain-badge"
                            data-powertrain={row.powertrain}
                          >
                            {row.powertrain}
                          </span>
                        </td>
                        <td>{price !== undefined ? money(price) : "—"}</td>
                        <td>{money(row.annual_energy_cost_gbp)}</td>
                        <td>{money(row.depreciation_cost_gbp)}</td>
                        <td>
                          <strong>{money(row.total_cost_per_mile_gbp)}</strong>
                        </td>
                        <td>{row.lifecycle_tonnes_co2e.toFixed(2)} t</td>
                        <td>
                          {row.fuel_type === "electric" ? (
                            <span title={row.break_even_reference_label ? `Compared with ${row.break_even_reference_label}, the cheapest-per-mile ICE in this segment` : undefined}>
                              {breakEvenLabel(row)}
                              {row.break_even_reference_label ? (
                                <small className="break-even-ref">vs {row.break_even_reference_label}</small>
                              ) : null}
                            </span>
                          ) : (
                            "ICE"
                          )}
                        </td>
                      </tr>
                    );
                  })}
                  {visibleTableRows.length === 0 ? (
                    <tr>
                      <td colSpan={8}>No vehicles match your table filter.</td>
                    </tr>
                  ) : null}
                </tbody>
              </table>
            </div>

            {rankedTableRows.length > 12 ? (
              <div className="table-footer-actions">
                <button
                  type="button"
                  className="secondary-btn"
                  onClick={() => setShowAllRows((prev) => !prev)}
                >
                  {showAllRows
                    ? "Show top 12 trims"
                    : `Show all ${rankedTableRows.length} trims`}
                </button>
              </div>
            ) : null}
          </article>
          <DashboardDisclosure title="Show cost and emissions charts">
            <section className="workspace-grid" aria-label="Fleet charts">
              <article className="panel panel-large">
                <PanelTitle
                  icon={<Car size={18} aria-hidden="true" />}
                  title="Cost vs Lifecycle CO₂e"
                  actions={
                    <div className="scatter-filter-pills" role="group" aria-label="Filter scatter plot by powertrain">
                      {["all", "EV", "Petrol Hybrid", "Diesel", "Petrol"].map((pt) => (
                        <button
                          key={pt}
                          type="button"
                          aria-pressed={scatterPowertrain === pt}
                          className={
                            scatterPowertrain === pt ? "filter-pill active" : "filter-pill"
                          }
                          onClick={() => setScatterPowertrain(pt)}
                        >
                          {pt === "all" ? "All" : pt}
                        </button>
                      ))}
                    </div>
                  }
                />
                <PanelIntro>
                  Each point is a UK vehicle trim in the active filter ({scatterRows.length} plotted). Bottom-left wins: lowest cost per mile and lowest lifecycle emissions. Click any dot to inspect its economics.
                </PanelIntro>
                <div className="chart-frame">
                  <ResponsiveContainer width="100%" height={330}>
                    <ScatterChart margin={{ top: 18, right: 24, bottom: 18, left: 0 }}>
                      <CartesianGrid stroke="#dce3dd" strokeDasharray="4 4" />
                      <XAxis
                        dataKey="total_cost_per_mile_gbp"
                        name="Cost / mile"
                        unit="£"
                        tickFormatter={(value) => money(Number(value))}
                        type="number"
                      />
                      <YAxis
                        dataKey="lifecycle_tonnes_co2e"
                        name="Lifecycle CO₂e"
                        unit="t"
                        tickFormatter={(value) => `${value}t`}
                        type="number"
                      />
                      <Tooltip content={<VehicleTooltip />} />
                      <Scatter
                        data={scatterRows}
                        name="Vehicles"
                        cursor="pointer"
                        onClick={(node) => {
                          const payload = node?.payload as ScenarioResult | undefined;
                          if (!payload) return;
                          setSelectedVehicleId(payload.vehicle_id);
                          setYourVehicle({
                            make: payload.make,
                            year: payload.model_year,
                            model: payload.model,
                            powertrain: payload.powertrain as
                              | "EV"
                              | "ICE"
                              | "Hybrid"
                              | "Mixed",
                          });
                        }}
                      >
                        {scatterRows.map((entry) => (
                          <Cell
                            fill={POWERTRAIN_COLORS[entry.powertrain] ?? "#334155"}
                            stroke={
                              entry.vehicle_id === selectedVehicleId ? "#0b1411" : "none"
                            }
                            strokeWidth={entry.vehicle_id === selectedVehicleId ? 2 : 0}
                            key={entry.vehicle_id}
                          />
                        ))}
                      </Scatter>
                    </ScatterChart>
                  </ResponsiveContainer>
                  <div className="scatter-legend" aria-label="Powertrain legend">
                    {Object.entries(POWERTRAIN_COLORS).map(([powertrain, color]) => (
                      <span key={powertrain}>
                        <i style={{ background: color }} aria-hidden="true" />
                        {powertrain}
                      </span>
                    ))}
                    <small>X: total cost/mile · Y: lifecycle tCO₂e</small>
                  </div>
                </div>
              </article>

              <article className="panel panel-tall">
                <PanelTitle
                  icon={<Layers size={18} aria-hidden="true" />}
                  title="Powertrain Averages"
                />
                <PanelIntro>
                  Live segment averages under your current mileage, charging mix, and energy rates.
                </PanelIntro>
                <div className="summary-list">
                  {powertrainSummary.map((row) => (
                    <div className="summary-row" key={row.powertrain}>
                      <span
                        className="dot"
                        style={{
                          background: POWERTRAIN_COLORS[row.powertrain] ?? "#334155",
                        }}
                        aria-hidden="true"
                      />
                      <div>
                        <strong>
                          {row.powertrain} ({row.vehicles})
                        </strong>
                        <small>
                          Energy {money(row.avg_annual_energy_cost_gbp)}/yr ·{" "}
                          {row.avg_lifecycle_tonnes_co2e.toFixed(1)} tCO₂e
                        </small>
                      </div>
                      <b>{money(row.avg_total_cost_per_mile_gbp)}/mi</b>
                    </div>
                  ))}
                </div>
              </article>
            </section>
          </DashboardDisclosure>
          <DashboardDisclosure title="Fleet and live energy highlights">
            <section className="metric-grid" aria-label="Scenario highlights">
              <MetricTile
                icon={<Gauge size={20} aria-hidden="true" />}
                label="Lowest cost"
                value={cheapest ? vehicleDisplayName(cheapest) : "n/a"}
                detail={
                  cheapest
                    ? `${money(cheapest.total_cost_per_mile_gbp)}/mile · range ${money(costPerMileRange(cheapest).low)}–${money(costPerMileRange(cheapest).high)}`
                    : ""
                }
              />
              <MetricTile
                icon={<PlugZap size={20} aria-hidden="true" />}
                label="Cleanest lifecycle"
                value={cleanest ? vehicleDisplayName(cleanest) : "n/a"}
                detail={cleanest ? `${cleanest.lifecycle_tonnes_co2e} tCO₂e` : ""}
              />
              <MetricTile
                icon={<BatteryCharging size={20} aria-hidden="true" />}
                label="Blended electricity"
                value={`${money(weightedElectricityPrice(overrides))}/kWh`}
                detail={`${homeShare}% home, ${offPeakShare}% off-peak`}
              />
              <MetricTile
                icon={<Fuel size={20} aria-hidden="true" />}
                label="Fuel prices"
                value={`${money(petrolPrice)} / ${money(dieselPrice)}`}
                detail={
                  fuelSnapshot
                    ? `petrol / diesel · GOV ${fuelSnapshot.date}${fuelSnapshot.stale ? " (cached)" : ""}`
                    : "petrol / diesel per litre"
                }
              />
              <MetricTile
                icon={<Leaf size={20} aria-hidden="true" />}
                label="UK grid CO₂ observation"
                value={
                  carbonSnapshot
                    ? `${Math.round(carbonSnapshot.forecast_gco2_per_kwh)} g/kWh`
                    : "Loading…"
                }
                detail={
                  carbonSnapshot
                    ? `${labelise(carbonSnapshot.index)} · ${
                        carbonSnapshot.generation_mix[0]?.fuel ?? "mix"
                      } ${carbonSnapshot.generation_mix[0]?.percentage ?? 0}%`
                    : "National Grid ESO API"
                }
              />
            </section>
          </DashboardDisclosure>
          <DashboardDisclosure title="Find a trim or look up a UK registration">
            <article className="panel panel-full">
              <PanelTitle
                icon={<Car size={18} aria-hidden="true" />}
                title="Pick a vehicle &amp; compare"
              />
              <PanelIntro>
                Search 49 UK consumer-car brands and 600+ models (1995–2026). Selecting a vehicle applies its catalog spec midpoints to the energy calculator and builds a side-by-side comparison below.
              </PanelIntro>

              <div className="picker-row">
                <fieldset className="picker-block">
                  <legend>Your vehicle</legend>
                  <VehicleFinder
                    label="UK consumer-car catalog"
                    value={yourVehicle}
                    onChange={handleYourVehicleChange}
                    clearable
                  />
                </fieldset>

                <fieldset className="picker-block">
                  <legend>Compare with up to 3 alternatives</legend>
                  <div className="compare-finder-stack">
                    {[0, 1, 2].map((slot) => (
                      <VehicleFinder
                        key={slot}
                        label={`Alternative ${slot + 1}`}
                        value={comparedVehicles[slot]}
                        onChange={(pick) => setComparedAt(slot, pick)}
                        clearable
                      />
                    ))}
                  </div>
                </fieldset>
              </div>

              {appliedSpecsNotice ? (
                <p className="applied-specs-banner" role="status" aria-live="polite">
                  {appliedSpecsNotice}
                </p>
              ) : null}

              {sideBySidePicks.length > 0 ? (
                <div className="table-wrap side-by-side-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Slot</th>
                        <th>Selected Vehicle</th>
                        <th>Powertrain</th>
                        <th>Catalog Specs</th>
                        <th>Est. Annual Energy</th>
                        <th>Est. Pence / Mile</th>
                        <th>Action</th>
                      </tr>
                    </thead>
                    <tbody>
                      {sideBySidePicks.map(({ slotLabel, pick, estimate }, idx) => (
                        <tr key={`${slotLabel}-${pick.make}-${pick.model}-${idx}`}>
                          <td>
                            <strong>{slotLabel}</strong>
                          </td>
                          <td>
                            <strong>
                              {pick.year} {pick.make} {pick.model}
                            </strong>
                            <SpecRanges pick={pick} />
                          </td>
                          <td>
                            <span
                              className="powertrain-badge"
                              data-powertrain={pick.powertrain}
                            >
                              {pick.powertrain}
                            </span>
                          </td>
                          <td>{estimate.efficiencyLabel}</td>
                          <td>
                            <strong>{money(estimate.annualGbp)}/yr</strong>
                          </td>
                          <td>{estimate.pencePerMile.toFixed(1)}p/mi</td>
                          <td>
                            {pick.specs ? (
                              <button
                                type="button"
                                className="secondary-btn-sm"
                                onClick={() => applySpecsToCalculator(pick)}
                              >
                                Load in calculator
                              </button>
                            ) : (
                              <span>Manual inputs</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="vehicle-summary-hint">
                  Pick a make, year, and model above to benchmark specific UK models side by side under your active tariff and annual mileage.
                </p>
              )}

              <details className="dvla-details">
                <summary>Or look up by UK registration (DVLA Vehicle Enquiry)</summary>
                <form className="dvla-form" onSubmit={importDvlaVehicle}>
                  <label className="sr-only" htmlFor="dvla-reg-input">
                    UK registration plate
                  </label>
                  <input
                    id="dvla-reg-input"
                    name="registration"
                    autoComplete="off"
                    spellCheck={false}
                    onChange={(event) => setRegistration(event.target.value)}
                    placeholder="AB23 CDE…"
                    value={registration}
                  />
                  <button title="Import DVLA vehicle data" type="submit">
                    <Search size={16} aria-hidden="true" />
                    <span>Import</span>
                  </button>
                </form>
                {importResult ? (
                  <p className="import-result" role="status" aria-live="polite">
                    {importResult}
                  </p>
                ) : null}
                {matchResults.length > 0 ? (
                  <div className="match-panel">
                    <strong>Likely trim matches</strong>
                    {matchResults.map((match) => (
                      <button
                        key={match.vehicle_id}
                        onClick={() => setSelectedVehicleId(match.vehicle_id)}
                        type="button"
                      >
                        <span>
                          <b>{match.vehicle}</b>
                          <small>{match.reasons.slice(0, 2).join(" ")}</small>
                        </span>
                        <em>{match.confidence}%</em>
                      </button>
                    ))}
                  </div>
                ) : null}
                {provenanceReport ? (
                  <div className="provenance-panel">
                    <strong>Source comparison</strong>
                    <span>{provenanceReport.summary}</span>
                    <div className="provenance-list">
                      {provenanceReport.comparisons.map((comparison) => (
                        <div
                          className={`provenance-row ${comparison.status}`}
                          key={comparison.field}
                        >
                          <div>
                            <b>{comparison.label}</b>
                            <small>{comparison.message}</small>
                          </div>
                          <div className="source-values">
                            {comparison.values.map((item) => (
                              <span key={`${comparison.field}-${item.source}`}>
                                <em>{item.source}</em>
                                {formatSourceValue(item.value)}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </details>
            </article>
          </DashboardDisclosure>
        </div>
      ) : null}

      {view === "energy" ? (
        <div className="dashboard-detail-stack">
          <p className="dashboard-context">{annualMiles.toLocaleString("en-GB")} miles per year · {homeShare}% home charging. <Link href={viewHref("compare")} scroll={false}>Edit driving assumptions</Link></p>
          {headToHead ? (
            <section className="panel selected-energy" aria-labelledby="selected-energy-title">
              <h2 id="selected-energy-title">Annual energy costs for your vehicles</h2>
              <p className="dashboard-context">Same estimates as Compare. Tariff and fuel price changes below update both views.</p>
              {headToHead.map((row, index) => (
                <div key={index}>
                  <span>{index === 0 ? "A" : "B"} · {vehicleDisplayName(row)}</span>
                  <strong>{money(row.annual_energy_cost_gbp)}/yr</strong>
                </div>
              ))}
              <p className="dashboard-context">
                Fuel: {fuelSnapshot ? `${fuelSnapshot.source_name}, ${fuelSnapshot.date}${fuelSnapshot.stale ? " (fallback)" : ""}` : "scenario reference until weekly prices load"}.
                {fuelSnapshot && (Math.abs(petrolPrice - fuelSnapshot.petrol_gbp_per_litre) > 0.001 || Math.abs(dieselPrice - fuelSnapshot.diesel_gbp_per_litre) > 0.001) ? " One or more fuel prices have been edited." : ""}
                {" "}Home tariff: {selectedLiveTariff ? `${selectedLiveTariff.display_name}, ${tariffRegionName(tariffRegion)} (${rateBasisLabel(selectedLiveTariff.rate_basis)}${selectedLiveTariff.rates_observed_at ? `, rate period ${formatDateLabel(selectedLiveTariff.rates_observed_at)}` : ""})${liveTariffsStale ? " (fallback)" : ""}` : tariffSourceLabel}.
              </p>
            </section>
          ) : null}
          <DashboardDisclosure title="Compare generic EV, petrol and diesel running costs">
          <article className="panel panel-full">
            <PanelTitle
              icon={<PlugZap size={18} aria-hidden="true" />}
              title="Annual energy cost — EV vs petrol vs diesel"
            />
            <PanelIntro>
              These reference estimates use the vehicle efficiency and battery inputs below. Your selected pair is shown above.
            </PanelIntro>

            <div className="energy-comparison-grid">
              <div
                className={
                  yourVehicle?.powertrain === "EV"
                    ? "energy-card highlighted"
                    : "energy-card"
                }
              >
                <span>
                  {yourVehicle?.powertrain === "EV"
                    ? "Your selection · electric"
                    : "Electric reference"}
                </span>
                <strong>
                  {yourVehicle?.powertrain === "EV"
                    ? `${yourVehicle.year} ${yourVehicle.make} ${yourVehicle.model}`
                    : `EV at ${evBatteryKwh} kWh, ${evEfficiencyKwh100km} kWh/100km`}
                </strong>
                <b>{money(energyCostBreakdown.ev.annualGbp)}/yr</b>
                <small>
                  {energyCostBreakdown.ev.pencePerMile.toFixed(1)}p/mile ·{" "}
                  {Math.round(energyCostBreakdown.ev.annualKwh).toLocaleString(
                    "en-GB"
                  )}{" "}
                  kWh/yr
                </small>
                {energyCostBreakdown.ev.standingAnnualGbp > 0 ? (
                  <em>
                    Includes {money(energyCostBreakdown.ev.standingAnnualGbp)}{" "}
                    standing charge
                  </em>
                ) : (
                  <em>
                    Charging mostly{" "}
                    {offPeakShare > 50 ? "overnight" : "during the day"}
                  </em>
                )}
              </div>
              <div
                className={
                  yourVehicle &&
                  (yourVehicle.powertrain === "ICE" ||
                    yourVehicle.powertrain === "Hybrid" ||
                    yourVehicle.powertrain === "Mixed")
                    ? "energy-card highlighted"
                    : "energy-card"
                }
              >
                <span>
                  {yourVehicle &&
                  (yourVehicle.powertrain === "ICE" ||
                    yourVehicle.powertrain === "Hybrid" ||
                    yourVehicle.powertrain === "Mixed")
                    ? "Your selection · petrol"
                    : "Petrol reference"}
                </span>
                <strong>
                  {yourVehicle &&
                  (yourVehicle.powertrain === "ICE" ||
                    yourVehicle.powertrain === "Hybrid" ||
                    yourVehicle.powertrain === "Mixed")
                    ? `${yourVehicle.year} ${yourVehicle.make} ${yourVehicle.model}`
                    : `Petrol at ${petrolMpgUk} mpg`}
                </strong>
                <b>{money(energyCostBreakdown.petrol.annualGbp)}/yr</b>
                <small>
                  {energyCostBreakdown.petrol.pencePerMile.toFixed(1)}p/mile ·{" "}
                  {Math.round(energyCostBreakdown.petrol.annualLitres).toLocaleString(
                    "en-GB"
                  )}{" "}
                  L/yr
                </small>
                <em>
                  {petrolMpgUk} mpg · {(petrolPrice * 100).toFixed(1)}p/litre
                </em>
              </div>
              <div className="energy-card">
                <span>Diesel reference</span>
                <strong>Diesel at {dieselMpgUk} mpg</strong>
                <b>{money(energyCostBreakdown.diesel.annualGbp)}/yr</b>
                <small>
                  {energyCostBreakdown.diesel.pencePerMile.toFixed(1)}p/mile ·{" "}
                  {Math.round(energyCostBreakdown.diesel.annualLitres).toLocaleString(
                    "en-GB"
                  )}{" "}
                  L/yr
                </small>
                <em>
                  {dieselMpgUk} mpg · {(dieselPrice * 100).toFixed(1)}p/litre
                </em>
              </div>
            </div>

            {annualCostSavings.saving > 1 ? (
              <p className="savings-line">
                The EV saves{" "}
                <strong>{money(annualCostSavings.saving)}/yr</strong> vs the{" "}
                {annualCostSavings.dearestPowertrain} equivalent at{" "}
                {annualMiles.toLocaleString("en-GB")} miles a year.
              </p>
            ) : annualCostSavings.saving < -1 ? (
              <p className="savings-line">
                At your inputs the {annualCostSavings.dearestPowertrain}{" "}
                equivalent is cheaper by{" "}
                <strong>{money(Math.abs(annualCostSavings.saving))}/yr</strong>.
                Try a lower off-peak rate or higher off-peak charging share.
              </p>
            ) : null}

            <div className="source-strip">
              {selectedTariff?.source_url ? (
                <a
                  href={selectedTariff.source_url}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {tariffSourceLabel}
                </a>
              ) : (
                <span>{tariffSourceLabel}</span>
              )}
              <span>
                Standing:{" "}
                {selectedTariff?.standing_charge_source ?? "custom user value"}
              </span>
            </div>
            {selectedTariff?.secondary_source_value_note ? (
              <p className="tariff-note">
                {selectedTariff.secondary_source_value_note}
              </p>
            ) : null}
          </article>
          </DashboardDisclosure>
          <DashboardDisclosure title="Edit tariff, fuel prices and vehicle efficiency">
            <div className="panel energy-settings">
            <fieldset className="energy-input-group">
              <legend>Your EV setup</legend>
              <div className="energy-inputs">
                <NumberField
                  label="Battery (kWh)"
                  name="evBatteryKwh"
                  max={200}
                  min={5}
                  step={1}
                  value={evBatteryKwh}
                  onChange={setEvBatteryKwh}
                />
                <NumberField
                  label="EV efficiency (kWh / 100km)"
                  name="evEfficiencyKwh100km"
                  max={40}
                  min={8}
                  step={0.5}
                  value={evEfficiencyKwh100km}
                  onChange={setEvEfficiencyKwh100km}
                />
                <label className="tariff-field">
                  <span>Home charger</span>
                  <select
                    name="chargerKw"
                    value={chargerKw}
                    onChange={(event) => setChargerKw(Number(event.target.value))}
                  >
                    <option value={2.3}>3-pin domestic — 2.3 kW</option>
                    <option value={3.6}>Type 1 — 3.6 kW</option>
                    <option value={7}>Type 2 wallbox — 7 kW</option>
                    <option value={11}>Type 2 (3-phase) — 11 kW</option>
                    <option value={22}>Type 2 fast AC — 22 kW</option>
                    <option value={50}>Public DC rapid — 50 kW</option>
                  </select>
                </label>
                <div className="charger-readout">
                  <span>Full charge time</span>
                  <strong>
                    {chargeTimeHours.toFixed(1)} h{chargerKw >= 50 ? " to 80%" : ""}
                  </strong>
                  <small>
                    {evBatteryKwh} kWh ÷ {chargerKw} kW
                  </small>
                </div>
              </div>
            </fieldset>

            <fieldset className="energy-input-group">
              <legend>Tariff &amp; charging window</legend>
              <div className="energy-inputs">
                <label className="tariff-field">
                  <span>Electricity region</span>
                  <select
                    name="tariffRegion"
                    value={tariffRegion}
                    onChange={(event) => {
                      setTariffRegion(event.target.value);
                      // Live rates are region-specific; return to a curated tariff
                      // until the new region's rates arrive.
                      if (selectedTariffId.startsWith("live:")) {
                        applyTariff(defaultTariff?.tariff_id ?? "custom");
                      }
                    }}
                  >
                    {UK_TARIFF_REGIONS.map((region) => (
                      <option key={region.code} value={region.code}>
                        {region.name} ({region.code})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="tariff-field tariff-select">
                  <span>
                    EV tariff
                    {liveTariffs.length > 0 ? (
                      <em className="live-tag" data-stale={liveTariffsStale}>
                        {liveTariffsStale ? "cached" : "live"}
                      </em>
                    ) : null}
                  </span>
                  <select
                    name="evTariff"
                    onChange={(event) => applyTariff(event.target.value)}
                    value={selectedTariffId}
                  >
                    {liveTariffs.length > 0 ? (
                      <optgroup
                        label={
                          liveTariffsStale
                            ? "Octopus (reference fallback)"
                            : `Octopus · ${tariffRegionName(tariffRegion)}`
                        }
                      >
                        {liveTariffs.map((tariff) => (
                          <option
                            key={tariff.product_code}
                            value={`live:${tariff.product_code}`}
                          >
                            {tariff.display_name}
                            {tariffRateSuffix(tariff)}
                          </option>
                        ))}
                      </optgroup>
                    ) : null}
                    <optgroup label="Curated UK tariffs">
                      {data.ev_tariffs.map((tariff) => (
                        <option key={tariff.tariff_id} value={tariff.tariff_id}>
                          {tariffDisplayName(tariff)}
                        </option>
                      ))}
                    </optgroup>
                    <option value="custom">Custom rates</option>
                  </select>
                </label>
                <NumberField
                  label="Off-peak p/kWh"
                  name="offPeakRateP"
                  max={80}
                  min={0}
                  step={0.1}
                  value={offPeakRateP}
                  onChange={(value) => {
                    setSelectedTariffId("custom");
                    setOffPeakRateP(value);
                  }}
                />
                <NumberField
                  label="Peak p/kWh"
                  name="peakRateP"
                  max={90}
                  min={0}
                  step={0.1}
                  value={peakRateP}
                  onChange={(value) => {
                    setSelectedTariffId("custom");
                    setPeakRateP(value);
                  }}
                />
                <NumberField
                  label="Standing p/day"
                  name="standingChargeP"
                  max={120}
                  min={0}
                  step={0.1}
                  value={standingChargeP}
                  onChange={(value) => {
                    setSelectedTariffId("custom");
                    setStandingChargeP(value);
                  }}
                />
                <RangeField
                  label="Off-peak / night charging"
                  name="offPeakShareManual"
                  max={100}
                  min={0}
                  step={5}
                  suffix="%"
                  value={offPeakShare}
                  onChange={(value) => {
                    setSelectedTariffId("custom");
                    setOffPeakShare(value);
                  }}
                />
                {selectedLiveTariff ? (
                  <p className="tariff-basis" data-basis={selectedLiveTariff.rate_basis}>
                    <strong>{rateBasisLabel(selectedLiveTariff.rate_basis)}</strong>{" "}
                    {selectedLiveTariff.rate_note}
                    {selectedLiveTariff.rates_observed_at
                      ? ` Latest band starts ${new Date(selectedLiveTariff.rates_observed_at).toLocaleDateString("en-GB")}.`
                      : ""}
                  </p>
                ) : selectedTariffId === "custom" ? (
                  <p className="tariff-basis" data-basis="user">
                    <strong>User-entered rates.</strong> Check them against your bill.
                  </p>
                ) : null}
                <div className="blended-readout">
                  <span>Blended unit rate</span>
                  <strong>
                    {energyCostBreakdown.blendedPerKwhP.toFixed(2)}p/kWh
                  </strong>
                </div>
              </div>
            </fieldset>

            <fieldset className="energy-input-group">
              <legend>ICE comparison &amp; fuel prices</legend>
              <div className="ice-inputs">
                <div className="ice-row">
                  <NumberField
                    label="Petrol MPG (UK)"
                    name="petrolMpgUk"
                    max={120}
                    min={15}
                    step={1}
                    value={petrolMpgUk}
                    onChange={setPetrolMpgUk}
                  />
                  <NumberField
                    label="Petrol p/litre"
                    name="petrolPencePerLitre"
                    max={300}
                    min={80}
                    step={0.1}
                    value={roundForInput(petrolPrice * 100)}
                    onChange={(value) => setPetrolPrice(value / 100)}
                  />
                </div>
                <div className="ice-row">
                  <NumberField
                    label="Diesel MPG (UK)"
                    name="dieselMpgUk"
                    max={120}
                    min={15}
                    step={1}
                    value={dieselMpgUk}
                    onChange={setDieselMpgUk}
                  />
                  <NumberField
                    label="Diesel p/litre"
                    name="dieselPencePerLitre"
                    max={320}
                    min={80}
                    step={0.1}
                    value={roundForInput(dieselPrice * 100)}
                    onChange={(value) => setDieselPrice(value / 100)}
                  />
                </div>
                <div className="fuel-source-readout">
                  <span>UK weekly averages (source date)</span>
                  <strong>
                    {fuelSnapshot
                      ? `${fuelSnapshot.source_name}, ${fuelSnapshot.date}${fuelSnapshot.stale ? " (stale or fallback)" : " (within 14-day policy)"}`
                      : "loading GOV.UK weekly fuel prices…"}
                  </strong>
                  {fuelSnapshot && (
                    <small>
                      {fuelSnapshot.note}{" "}
                      Checked {new Date(fuelSnapshot.fetched_at).toLocaleString("en-GB")}.{" "}
                      <a href={fuelSnapshot.source_url} target="_blank" rel="noopener noreferrer">Source CSV</a>
                    </small>
                  )}
                </div>
              </div>
            </fieldset>

            </div>
          </DashboardDisclosure>
        </div>
      ) : null}

      {view === "charging" ? (
        <div className="dashboard-detail-stack">
          <p className="dashboard-context">UK station search covers all connector types. It does not filter for either selected vehicle.</p>
          <ChargingMap cvModel={data.cv_model} />
        </div>
      ) : null}

      {view === "lab" ? (
        <div className="dashboard-detail-stack">
          <article className="panel panel-full">
            <PanelTitle
              icon={<Bot size={18} aria-hidden="true" />}
              title="Ask the dataset"
              actions={
                <label className="agent-mode-toggle">
                  <input
                    type="checkbox"
                    checked={agentUseLiveOverrides}
                    onChange={(e) => setAgentUseLiveOverrides(e.target.checked)}
                  />
                  <span>Use live sliders ({annualMiles.toLocaleString("en-GB")} mi)</span>
                </label>
              }
            />
            <PanelIntro>
              The advisor searches the full catalogue and can use your driving assumptions. Model diagnostics use Vehicle A.
            </PanelIntro>
            <div className="agent-prompt-chips" role="group" aria-label="Example questions">
              {AGENT_PROMPTS.map((prompt) => (
                <button
                  key={prompt}
                  type="button"
                  className="filter-pill"
                  onClick={() => {
                    setAgentDraft(prompt);
                    setAgentQuestion(prompt);
                  }}
                >
                  {prompt}
                </button>
              ))}
            </div>
            <form className="agent-form" onSubmit={askAgent}>
              <label className="sr-only" htmlFor="agent-question-input">
                Agent question
              </label>
              <input
                id="agent-question-input"
                name="agentQuestion"
                aria-label="Agent question"
                autoComplete="off"
                onChange={(event) => setAgentDraft(event.target.value)}
                placeholder="e.g. low cost EV for 8000 miles a year…"
                value={agentDraft}
              />
              <button title="Run advisor" type="submit">
                <Search size={16} aria-hidden="true" />
                <span>Ask</span>
              </button>
            </form>
            {agentQuestion && agentResult ? (
              <div aria-live="polite">
                <p className="agent-answer">{agentResult.answer}</p>
                {agentResult.recommendation ? (
                  <div className="agent-recommendation">
                    <strong>{agentResult.recommendation.vehicle}</strong>
                    <span>{agentResult.recommendation.reason}</span>
                  </div>
                ) : null}
                <div className="agent-grid">
                  <div>
                    <div className="mini-title">
                      <ListChecks size={15} aria-hidden="true" />
                      <span>Reasoning steps</span>
                    </div>
                    <ol className="agent-steps">
                      {agentResult.steps.map((step) => (
                        <li key={step.step}>
                          <strong>{step.action}</strong>
                          <span>{step.observation}</span>
                        </li>
                      ))}
                    </ol>
                  </div>
                  <div>
                    <div className="mini-title">
                      <Database size={15} aria-hidden="true" />
                      <span>Retrieved citations</span>
                    </div>
                    <div className="citation-list">
                      {agentResult.citations.map((hit) => (
                        <a
                          href={`/api/rag?q=${encodeURIComponent(agentQuestion)}`}
                          key={hit.id}
                        >
                          <strong>{hit.title}</strong>
                          <span>
                            {hit.source} · score {hit.score}
                          </span>
                        </a>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            ) : (
              <p className="agent-empty">
                Select a prompt above or ask your own question to trace retrieval, scenario scoring, and citations.
              </p>
            )}
          </article>
          <DashboardDisclosure title="Model diagnostics and API examples">
            <IntelligenceLabPanel
              model={data.model}
              sequenceModel={data.sequence_model}
              signalProcessing={data.signal_processing}
              selectedRow={headToHead?.[0] ?? selectedScenarioRow}
              apiExamples={data.api_examples}
            />
          </DashboardDisclosure>
          <button className="dashboard-action dashboard-architecture" type="button" onClick={() => setIsArchModalOpen(true)}>
            <Info size={16} aria-hidden="true" /> Pipeline architecture
          </button>
        </div>
      ) : null}

      <ArchitectureModal
        isOpen={isArchModalOpen}
        onClose={() => setIsArchModalOpen(false)}
      />
    </main>
  );
}
