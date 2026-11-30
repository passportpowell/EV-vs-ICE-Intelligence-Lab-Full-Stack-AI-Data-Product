import { fetchWithTimeout } from "@/lib/http";

// Live Octopus Energy product feed.
// Octopus exposes a public REST API at api.octopus.energy that does not
// require authentication for product metadata or display rates.
//
// Docs: https://developer.octopus.energy/docs/api/

export type OctopusTariffSnapshot = {
  product_code: string;
  display_name: string;
  brand: string;
  is_green: boolean;
  available_from: string;
  available_to: string | null;
  region: string;
  unit_rate_p_per_kwh: number;
  off_peak_p_per_kwh: number | null;
  peak_p_per_kwh: number | null;
  standing_charge_p_per_day: number;
  /**
   * How the rates were derived: a fixed time-of-use schedule, a single flat
   * rate, an estimate from half-hourly (Agile) prices, or a dated reference
   * when the published schedule has not been updated recently.
   */
  rate_basis: RateBasis;
  /** Start of the most recent published unit-rate band. */
  rates_observed_at: string | null;
  rate_note: string;
  description: string;
  source_url: string;
};

export type RateBasis =
  | "time_of_use"
  | "flat"
  | "half_hourly_estimate"
  | "dated_reference"
  | "fallback_reference";

export type OctopusFeed = {
  fetched_at: string;
  source_name: string;
  source_url: string;
  region: string;
  tariffs: OctopusTariffSnapshot[];
  stale: boolean;
  note: string;
};

const OCTOPUS_BASE = "https://api.octopus.energy/v1";

// London region "C" — most populous; users can override via query param.
export const DEFAULT_REGION = "C";

// GB distribution (DNO) regions as used in Octopus tariff codes. I and O are
// not used.
export const UK_TARIFF_REGIONS: ReadonlyArray<{ code: string; name: string }> = [
  { code: "A", name: "Eastern England" },
  { code: "B", name: "East Midlands" },
  { code: "C", name: "London" },
  { code: "D", name: "Merseyside & North Wales" },
  { code: "E", name: "West Midlands" },
  { code: "F", name: "North East England" },
  { code: "G", name: "North West England" },
  { code: "H", name: "Southern England" },
  { code: "J", name: "South East England" },
  { code: "K", name: "South Wales" },
  { code: "L", name: "South West England" },
  { code: "M", name: "Yorkshire" },
  { code: "N", name: "South Scotland" },
  { code: "P", name: "North Scotland" },
];

export function normaliseTariffRegion(raw: string | null | undefined): string {
  const code = (raw ?? "").trim().toUpperCase();
  return UK_TARIFF_REGIONS.some((region) => region.code === code)
    ? code
    : DEFAULT_REGION;
}

// Published schedules older than this are labelled as dated references.
const STALE_RATE_DAYS = 31;

// Curated list of Octopus product codes that are interesting for EV drivers.
// We pull each one individually because the public products list is paginated
// and noisy. These IDs are stable and widely referenced in their docs.
const PRODUCT_CODES = [
  "AGILE-24-10-01",
  "GO-VAR-22-10-14",
  "INTELLI-VAR-22-10-14",
  "COSY-22-12-08",
];

const FALLBACK: OctopusFeed = {
  fetched_at: new Date(0).toISOString(),
  source_name: "Octopus Energy public API",
  source_url: "https://developer.octopus.energy/",
  region: DEFAULT_REGION,
  stale: true,
  note: "Live Octopus refresh unavailable; returning curated fallback rates.",
  tariffs: [
    {
      product_code: "AGILE-24-10-01",
      display_name: "Agile Octopus October 2024",
      brand: "OCTOPUS_ENERGY",
      is_green: true,
      available_from: "2024-10-01",
      available_to: null,
      region: DEFAULT_REGION,
      unit_rate_p_per_kwh: 22.5,
      off_peak_p_per_kwh: null,
      peak_p_per_kwh: null,
      standing_charge_p_per_day: 47.85,
      rate_basis: "fallback_reference",
      rates_observed_at: null,
      rate_note: "Curated reference rate; live Octopus data unavailable.",
      description:
        "Half-hourly variable tariff that tracks wholesale prices, capped at 100p/kWh.",
      source_url: `${OCTOPUS_BASE}/products/AGILE-24-10-01/`,
    },
    {
      product_code: "GO-VAR-22-10-14",
      display_name: "Octopus Go (variable)",
      brand: "OCTOPUS_ENERGY",
      is_green: true,
      available_from: "2022-10-14",
      available_to: null,
      region: DEFAULT_REGION,
      unit_rate_p_per_kwh: 26.0,
      off_peak_p_per_kwh: 8.5,
      peak_p_per_kwh: 26.0,
      standing_charge_p_per_day: 47.85,
      rate_basis: "fallback_reference",
      rates_observed_at: null,
      rate_note: "Curated reference rate; live Octopus data unavailable.",
      description:
        "EV smart tariff with a 5-hour overnight cheap window for off-peak charging.",
      source_url: `${OCTOPUS_BASE}/products/GO-VAR-22-10-14/`,
    },
    {
      product_code: "INTELLI-VAR-22-10-14",
      display_name: "Intelligent Octopus Go (variable)",
      brand: "OCTOPUS_ENERGY",
      is_green: true,
      available_from: "2022-10-14",
      available_to: null,
      region: DEFAULT_REGION,
      unit_rate_p_per_kwh: 26.0,
      off_peak_p_per_kwh: 7.0,
      peak_p_per_kwh: 26.0,
      standing_charge_p_per_day: 47.85,
      rate_basis: "fallback_reference",
      rates_observed_at: null,
      rate_note: "Curated reference rate; live Octopus data unavailable.",
      description:
        "Smart EV tariff that schedules charging into 6 hours of low rates each night.",
      source_url: `${OCTOPUS_BASE}/products/INTELLI-VAR-22-10-14/`,
    },
  ],
};

type OctopusProductPayload = {
  code: string;
  display_name: string;
  description: string;
  is_green: boolean;
  brand: string;
  available_from: string;
  available_to: string | null;
  single_register_electricity_tariffs?: Record<string, RegionPayload>;
  dual_register_electricity_tariffs?: Record<string, RegionPayload>;
};

type RegionPayload = {
  direct_debit_monthly?: TariffRates;
  direct_debit_quarterly?: TariffRates;
  varying?: TariffRates;
};

type TariffRates = {
  code: string;
  standard_unit_rate_inc_vat?: number;
  day_unit_rate_inc_vat?: number;
  night_unit_rate_inc_vat?: number;
  standing_charge_inc_vat?: number;
};

function pickRegionRates(
  product: OctopusProductPayload,
  region: string
): TariffRates | null {
  const single = product.single_register_electricity_tariffs?.[`_${region}`];
  const dual = product.dual_register_electricity_tariffs?.[`_${region}`];
  return (
    single?.direct_debit_monthly ??
    single?.varying ??
    dual?.direct_debit_monthly ??
    dual?.varying ??
    null
  );
}

type UnitRateBand = {
  value_inc_vat: number;
  valid_from: string;
  valid_to: string | null;
};

type UnitRatesPayload = { results?: UnitRateBand[] };

export type UnitRateSummary = {
  unit_rate_p_per_kwh: number;
  off_peak_p_per_kwh: number | null;
  peak_p_per_kwh: number | null;
  rate_basis: RateBasis;
  rates_observed_at: string | null;
  rate_note: string;
};

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Summarise published unit-rate bands into a time-weighted average, off-peak
 * and peak rate for the most recent 24 hours of the schedule.
 */
export function summariseUnitRates(
  bands: UnitRateBand[],
  now: Date = new Date()
): UnitRateSummary | null {
  const sorted = bands
    .filter((band) => Number.isFinite(band.value_inc_vat))
    .sort((a, b) => Date.parse(b.valid_from) - Date.parse(a.valid_from));
  if (sorted.length === 0) return null;

  const latestFrom = Date.parse(sorted[0].valid_from);
  const windowEnd = sorted[0].valid_to
    ? Date.parse(sorted[0].valid_to)
    : Math.max(latestFrom + 30 * 60 * 1000, now.getTime());
  const windowStart = windowEnd - DAY_MS;

  let weighted = 0;
  let covered = 0;
  const day: Array<{ value: number; minutes: number }> = [];
  for (const band of sorted) {
    const from = Math.max(Date.parse(band.valid_from), windowStart);
    const to = Math.min(
      band.valid_to ? Date.parse(band.valid_to) : windowEnd,
      windowEnd
    );
    if (to <= from) continue;
    const minutes = (to - from) / 60000;
    weighted += band.value_inc_vat * minutes;
    covered += minutes;
    day.push({ value: band.value_inc_vat, minutes });
  }
  if (covered === 0) return null;

  const average = round2(weighted / covered);
  const distinct = [...new Set(day.map((band) => band.value))];
  const observedAt = sorted[0].valid_from;

  let summary: UnitRateSummary;
  if (distinct.length === 1) {
    summary = {
      unit_rate_p_per_kwh: average,
      off_peak_p_per_kwh: null,
      peak_p_per_kwh: average,
      rate_basis: "flat",
      rates_observed_at: observedAt,
      rate_note: "Single flat unit rate.",
    };
  } else if (distinct.length > 4) {
    // Half-hourly pricing (Agile): estimate overnight charging as the cheapest
    // six hours of the latest published day.
    const slots = day.flatMap((band) =>
      Array.from({ length: Math.max(1, Math.round(band.minutes / 30)) }, () => band.value)
    );
    const cheapest = [...slots].sort((a, b) => a - b).slice(0, 12);
    summary = {
      unit_rate_p_per_kwh: average,
      off_peak_p_per_kwh: round2(cheapest.reduce((total, v) => total + v, 0) / cheapest.length),
      peak_p_per_kwh: round2(Math.max(...slots)),
      rate_basis: "half_hourly_estimate",
      rates_observed_at: observedAt,
      rate_note:
        "Estimate: off-peak is the average of the cheapest 6 hours in the latest published day. Agile prices change every 30 minutes.",
    };
  } else {
    summary = {
      unit_rate_p_per_kwh: average,
      off_peak_p_per_kwh: round2(Math.min(...distinct)),
      peak_p_per_kwh: round2(Math.max(...distinct)),
      rate_basis: "time_of_use",
      rates_observed_at: observedAt,
      rate_note: "Published time-of-use schedule.",
    };
  }

  if ((now.getTime() - windowEnd) / DAY_MS > STALE_RATE_DAYS) {
    summary.rate_basis = "dated_reference";
    summary.rate_note = `Dated reference: the latest published rates end ${new Date(windowEnd).toISOString().slice(0, 10)}. The product may be closed to new customers.`;
  }
  return summary;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

async function fetchJson<T>(url: string): Promise<T | null> {
  const response = await fetchWithTimeout(
    url,
    { cache: "no-store", headers: { Accept: "application/json" } },
    7000
  );
  return response.ok ? ((await response.json()) as T) : null;
}

async function fetchProduct(
  code: string,
  region: string
): Promise<OctopusTariffSnapshot | null> {
  const url = `${OCTOPUS_BASE}/products/${code}/`;
  try {
    const product = await fetchJson<OctopusProductPayload>(url);
    if (!product) return null;
    const rates = pickRegionRates(product, region);
    if (!rates) return null;

    // Product metadata no longer carries unit rates for most EV tariffs, so
    // read the published rate bands (96 covers two days of half-hours).
    const ratesUrl = `${OCTOPUS_BASE}/products/${code}/electricity-tariffs/${rates.code}/standard-unit-rates/?page_size=96`;
    const bands = await fetchJson<UnitRatesPayload>(ratesUrl);
    const summary = summariseUnitRates(bands?.results ?? []);

    const inline = rates.standard_unit_rate_inc_vat ?? rates.day_unit_rate_inc_vat;
    if (!summary && inline === undefined) return null;

    return {
      product_code: product.code,
      display_name: product.display_name,
      brand: product.brand,
      is_green: product.is_green,
      available_from: product.available_from,
      available_to: product.available_to,
      region,
      unit_rate_p_per_kwh: summary?.unit_rate_p_per_kwh ?? round2(inline ?? 0),
      off_peak_p_per_kwh:
        summary?.off_peak_p_per_kwh ?? rates.night_unit_rate_inc_vat ?? null,
      peak_p_per_kwh: summary?.peak_p_per_kwh ?? inline ?? null,
      standing_charge_p_per_day: round2(rates.standing_charge_inc_vat ?? 0),
      rate_basis: summary?.rate_basis ?? "flat",
      rates_observed_at: summary?.rates_observed_at ?? null,
      rate_note: summary?.rate_note ?? "Single flat unit rate from product metadata.",
      description: product.description,
      source_url: ratesUrl,
    };
  } catch {
    return null;
  }
}

export async function fetchOctopusTariffs(
  region: string = DEFAULT_REGION
): Promise<OctopusFeed> {
  try {
    const results = await Promise.all(
      PRODUCT_CODES.map((code) => fetchProduct(code, region))
    );
    const tariffs = results.filter(
      (item): item is OctopusTariffSnapshot => item !== null
    );

    if (tariffs.length === 0) {
      return {
        ...FALLBACK,
        region,
        fetched_at: new Date().toISOString(),
      };
    }

    return {
      fetched_at: new Date().toISOString(),
      source_name: "Octopus Energy public API",
      source_url: `${OCTOPUS_BASE}/products/`,
      region,
      tariffs,
      stale: false,
      note: `Published unit rates for region ${region}, VAT inclusive. Check each tariff's rate basis: some are estimates or dated references.`,
    };
  } catch {
    return {
      ...FALLBACK,
      region,
      fetched_at: new Date().toISOString(),
    };
  }
}
