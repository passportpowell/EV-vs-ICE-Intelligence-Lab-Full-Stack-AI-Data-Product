import { fetchWithTimeout } from "@/lib/http";

// UK charging-station feed.
//
// Primary source: OpenStreetMap via the Overpass API. OSM has crowd-sourced
// charging-station POIs across the entire UK, no API key required, free
// to use under ODbL.
//
// Optional secondary: OpenChargeMap. As of 2024 OCM tightened its policy
// and now requires an API key for the public /poi endpoint. If
// OPENCHARGEMAP_API_KEY is set we'll merge OCM rows on top of the
// Overpass results.
//
// Final fallback: a small curated list of well-known UK ultra-rapid
// hubs so the dashboard has something to plot when both upstreams are
// unreachable.

export type ChargingStation = {
  id: number;
  title: string;
  operator: string;
  town: string;
  postcode: string;
  country: string;
  lat: number;
  lng: number;
  max_power_kw: number;
  connectors: Array<{ type: string; power_kw: number; quantity: number }>;
  is_operational: boolean;
  last_verified: string | null;
  source_url: string;
};

export type ChargingStationsFeed = {
  fetched_at: string;
  source_name: string;
  source_url: string;
  country_code: string;
  count: number;
  min_power_kw: number;
  stale: boolean;
  /** Time since retrieval, or null when serving example stations. */
  snapshot_age_seconds?: number | null;
  source_updated_at?: string | null;
  note: string;
  stations: ChargingStation[];
};

const OVERPASS_ENDPOINT = "https://overpass-api.de/api/interpreter";
const OCM_BASE = "https://api.openchargemap.io/v3/poi";

const FALLBACK_STATIONS: ChargingStation[] = [
  station(304842, "Gridserve Braintree", "Gridserve", "Braintree", "CM77 8YA", 51.892, 0.5786, 350, "CCS", 350, 30),
  station(208122, "Tesla Supercharger Heathrow", "Tesla", "Hounslow", "TW6 1QG", 51.4717, -0.4596, 250, "Tesla CCS", 250, 16),
  station(168720, "InstaVolt Banbury", "InstaVolt", "Banbury", "OX17 1JD", 52.0598, -1.3406, 125, "CCS", 125, 6),
  station(310512, "Gridserve Electric Forecourt Norwich", "Gridserve", "Norwich", "NR4 6DJ", 52.611, 1.2486, 350, "CCS", 350, 36),
  station(258400, "MFG EV Power Knutsford", "MFG", "Knutsford", "WA16 6JJ", 53.3145, -2.3698, 300, "CCS", 300, 8),
  station(165220, "BP Pulse Hammersmith", "BP Pulse", "London", "W6 0NW", 51.4912, -0.2236, 150, "CCS", 150, 4),
  station(177822, "Osprey Newark", "Osprey", "Newark", "NG24 2EQ", 53.0746, -0.7975, 175, "CCS", 175, 8),
  station(289614, "Fastned Bristol", "Fastned", "Bristol", "BS34 5RJ", 51.5181, -2.5654, 300, "CCS", 300, 4),
  station(195422, "Ionity Maidstone", "Ionity", "Maidstone", "ME17 2QL", 51.255, 0.585, 350, "CCS", 350, 6),
  station(214558, "Tesla Supercharger Aberdeen", "Tesla", "Aberdeen", "AB12 4XS", 57.0858, -2.205, 250, "Tesla CCS", 250, 12),
  station(307210, "Gridserve M5 Brent Knoll", "Gridserve", "Highbridge", "TA9 4HZ", 51.265, -2.948, 350, "CCS", 350, 12),
  station(317710, "Tesla Supercharger Glasgow", "Tesla", "Glasgow", "G2 6AA", 55.8587, -4.2592, 250, "Tesla CCS", 250, 12),
];

function station(
  id: number,
  title: string,
  operator: string,
  town: string,
  postcode: string,
  lat: number,
  lng: number,
  power: number,
  connectorType: string,
  connectorPower: number,
  quantity: number
): ChargingStation {
  return {
    id,
    title,
    operator,
    town,
    postcode,
    country: "United Kingdom",
    lat,
    lng,
    max_power_kw: power,
    connectors: [{ type: connectorType, power_kw: connectorPower, quantity }],
    is_operational: true,
    last_verified: null,
    source_url: `https://openstreetmap.org/node/${id}`,
  };
}

// ---------------------------------------------------------------------------
// Overpass / OSM
// ---------------------------------------------------------------------------

type OverpassNode = {
  type: "node";
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
};

type OverpassPayload = {
  elements: OverpassNode[];
  remark?: string;
  osm3s?: { timestamp_osm_base?: string };
};

function powerFromTags(tags: Record<string, string>): {
  maxPower: number;
  connectors: ChargingStation["connectors"];
} {
  // OSM tags charging stations with one or more
  // ``socket:<connector>:output`` keys (e.g. socket:type2_combo:output=50 kW).
  // We pull every output, parse the kW, and pick the highest as headline.
  const connectors: ChargingStation["connectors"] = [];
  let maxPower = 0;
  for (const [key, value] of Object.entries(tags)) {
    const match = key.match(/^socket:([a-z0-9_-]+):output$/);
    if (!match) continue;
    const kw = parseFloat(value);
    if (!Number.isFinite(kw)) continue;
    const type = match[1].replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
    const qty = parseInt(tags[`socket:${match[1]}`] ?? "1", 10) || 1;
    connectors.push({ type, power_kw: kw, quantity: qty });
    if (kw > maxPower) maxPower = kw;
  }
  if (maxPower === 0) {
    // Some entries only set ``maxstay`` or ``charging_station:output``.
    for (const key of ["charging_station:output", "output", "max_power"]) {
      const v = tags[key];
      if (!v) continue;
      const kw = parseFloat(v);
      if (Number.isFinite(kw) && kw > maxPower) maxPower = kw;
    }
  }
  return { maxPower, connectors };
}

async function fetchOverpassStations(
  minPowerKw: number,
  limit: number
): Promise<{ stations: ChargingStation[]; updatedAt: string | null }> {
  // Ask Overpass for a generous slice; we filter by power afterwards.
  // Many UK OSM stations lack power-output tags, so we keep those and
  // mark their power as 0 — UI can decide whether to show them.
  const overpassLimit = Math.min(limit * 3, 6000);
  const query =
    `[out:json][timeout:4];` +
    `area["ISO3166-1"="GB"][boundary=administrative]->.uk;` +
    `node[amenity=charging_station](area.uk);` +
    `out body ${overpassLimit};`;

  const response = await fetchWithTimeout(
    OVERPASS_ENDPOINT,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        "User-Agent": "ev-vs-ice-intelligence-lab/1.0",
      },
      body: new URLSearchParams({ data: query }).toString(),
      cache: "no-store",
    },
    5000
  );
  if (!response.ok) {
    throw new Error(`Overpass HTTP ${response.status}`);
  }
  const payload = (await response.json()) as OverpassPayload;
  if (payload.remark) {
    // Soft errors come back as 200 with a ``remark`` field.
    throw new Error(`Overpass: ${payload.remark}`);
  }
  const stations: ChargingStation[] = [];
  for (const node of payload.elements) {
    if (node.type !== "node") continue;
    const tags = node.tags ?? {};
    const { maxPower, connectors } = powerFromTags(tags);
    // Keep stations with no power info (very common on OSM) when the
    // user-asked floor is the absolute zero. Otherwise filter.
    if (minPowerKw > 0 && maxPower > 0 && maxPower < minPowerKw) continue;
    if (minPowerKw > 0 && maxPower === 0) continue;
    const operator =
      tags.operator ?? tags["operator:wikidata"] ?? tags.brand ?? "Unknown";
    stations.push({
      id: node.id,
      title: tags.name ?? `${operator} charging station`,
      operator,
      town: tags["addr:city"] ?? tags["addr:town"] ?? tags["addr:suburb"] ?? "",
      postcode: tags["addr:postcode"] ?? "",
      country: "United Kingdom",
      lat: node.lat,
      lng: node.lon,
      max_power_kw: maxPower,
      connectors:
        connectors.length > 0
          ? connectors
          : [{ type: "Unknown", power_kw: maxPower, quantity: 1 }],
      is_operational: tags.access !== "no",
      last_verified: tags["check_date"] ?? null,
      source_url: `https://www.openstreetmap.org/node/${node.id}`,
    });
  }
  return {
    stations: stations.sort((a, b) => b.max_power_kw - a.max_power_kw).slice(0, limit),
    updatedAt: payload.osm3s?.timestamp_osm_base ?? null,
  };
}

// ---------------------------------------------------------------------------
// OpenChargeMap (optional — only if OPENCHARGEMAP_API_KEY is set)
// ---------------------------------------------------------------------------

type OcmConnection = {
  ConnectionType?: { Title?: string | null } | null;
  PowerKW?: number | null;
  Quantity?: number | null;
};

type OcmPoi = {
  ID: number;
  AddressInfo?: {
    Title?: string | null;
    Town?: string | null;
    Postcode?: string | null;
    Country?: { Title?: string | null } | null;
    Latitude?: number | null;
    Longitude?: number | null;
  } | null;
  OperatorInfo?: { Title?: string | null } | null;
  StatusType?: { IsOperational?: boolean | null } | null;
  Connections?: OcmConnection[] | null;
  DateLastVerified?: string | null;
};

async function fetchOcmStations(
  apiKey: string,
  minPowerKw: number,
  limit: number
): Promise<ChargingStation[]> {
  const params = new URLSearchParams({
    output: "json",
    countrycode: "GB",
    minpowerkw: String(minPowerKw),
    maxresults: String(Math.min(limit, 500)),
    verbose: "false",
    compact: "true",
  });
  const url = `${OCM_BASE}/?${params.toString()}`;
  const response = await fetchWithTimeout(
    url,
    {
      headers: {
        Accept: "application/json",
        "User-Agent": "ev-vs-ice-intelligence-lab/1.0",
        "X-API-Key": apiKey,
      },
      cache: "no-store",
    },
    5000
  );
  if (!response.ok) throw new Error(`OCM HTTP ${response.status}`);
  const payload = (await response.json()) as OcmPoi[];
  const out: ChargingStation[] = [];
  for (const poi of payload) {
    const a = poi.AddressInfo;
    if (!a || typeof a.Latitude !== "number" || typeof a.Longitude !== "number") continue;
    const connections = (poi.Connections ?? [])
      .filter((c): c is OcmConnection => Boolean(c))
      .map((c) => ({
        type: c.ConnectionType?.Title ?? "Unknown",
        power_kw: c.PowerKW ?? 0,
        quantity: c.Quantity ?? 1,
      }));
    const maxPower = connections.reduce(
      (max, c) => (c.power_kw > max ? c.power_kw : max),
      0
    );
    if (maxPower < minPowerKw) continue;
    out.push({
      id: poi.ID,
      title: a.Title ?? `Site ${poi.ID}`,
      operator: poi.OperatorInfo?.Title ?? "Unknown",
      town: a.Town ?? "",
      postcode: a.Postcode ?? "",
      country: a.Country?.Title ?? "United Kingdom",
      lat: a.Latitude,
      lng: a.Longitude,
      max_power_kw: maxPower,
      connectors: connections,
      is_operational: poi.StatusType?.IsOperational ?? true,
      last_verified: poi.DateLastVerified ?? null,
      source_url: `https://openchargemap.org/site/poi/details/${poi.ID}`,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Public entry point
// ---------------------------------------------------------------------------

const LIVE_TTL_MS = 6 * 60 * 60 * 1000;
const RETRY_MS = 2 * 60 * 1000;
const SNAPSHOT_LIMIT = 2000;
let lastGoodSnapshot: ChargingStationsFeed | null = null;
let lastAttemptAt: number | null = null;
let inFlight: Promise<void> | null = null;

async function refreshSnapshot() {
  const ocmKey = process.env.OPENCHARGEMAP_API_KEY;
  const [osm, ocm] = await Promise.allSettled([
    fetchOverpassStations(0, SNAPSHOT_LIMIT),
    ocmKey ? fetchOcmStations(ocmKey, 0, SNAPSHOT_LIMIT) : Promise.resolve([]),
  ]);
  const osmRows = osm.status === "fulfilled" ? osm.value.stations : [];
  const ocmRows = ocm.status === "fulfilled" ? ocm.value : [];
  const byLocation = new Map<string, ChargingStation>();
  for (const row of [...ocmRows, ...osmRows]) {
    const key = `${row.lat.toFixed(3)},${row.lng.toFixed(3)}`;
    if (!byLocation.has(key)) byLocation.set(key, row);
  }
  const stations = [...byLocation.values()].sort((a, b) => b.max_power_kw - a.max_power_kw).slice(0, SNAPSHOT_LIMIT);
  if (stations.length === 0) return;
  const both = osmRows.length > 0 && ocmRows.length > 0;
  lastGoodSnapshot = {
    fetched_at: new Date().toISOString(),
    source_name: both ? "OpenStreetMap and OpenChargeMap" : ocmRows.length > 0 ? "OpenChargeMap" : "OpenStreetMap (Overpass)",
    source_url: ocmRows.length > 0 && !both ? "https://openchargemap.org/" : "https://www.openstreetmap.org/copyright",
    source_updated_at: osm.status === "fulfilled" && osmRows.length > 0 && !both ? osm.value.updatedAt : null,
    country_code: "GB",
    count: stations.length,
    min_power_kw: 0,
    stale: false,
    snapshot_age_seconds: 0,
    note: "Directory snapshot. Coverage is limited and connector availability can change.",
    stations,
  };
}

export async function fetchChargingStations(opts: {
  countryCode?: string;
  minPowerKw?: number;
  limit?: number;
  snapshotOnly?: boolean;
}): Promise<ChargingStationsFeed> {
  const now = Date.now();
  const existingAge = lastGoodSnapshot ? now - Date.parse(lastGoodSnapshot.fetched_at) : Infinity;
  if (!opts.snapshotOnly && existingAge >= LIVE_TTL_MS) {
    if (!inFlight && (lastAttemptAt === null || now - lastAttemptAt >= RETRY_MS)) {
      lastAttemptAt = now;
      inFlight = refreshSnapshot().finally(() => { inFlight = null; });
    }
    await inFlight;
  }

  const minPower = opts.minPowerKw ?? 50;
  const limit = Math.min(opts.limit ?? 800, SNAPSHOT_LIMIT);
  const snapshot = lastGoodSnapshot;
  const stations = (snapshot?.stations ?? FALLBACK_STATIONS).filter((row) => row.max_power_kw >= minPower).slice(0, limit);
  const age = snapshot ? Math.max(0, Date.now() - Date.parse(snapshot.fetched_at)) : null;
  if (snapshot && age !== null) {
    return {
      ...snapshot,
      count: stations.length,
      min_power_kw: minPower,
      stale: age >= LIVE_TTL_MS || (snapshot.source_updated_at
        ? Date.now() - Date.parse(snapshot.source_updated_at) >= 24 * 60 * 60 * 1000
        : false),
      snapshot_age_seconds: Math.floor(age / 1000),
      stations,
    };
  }
  return {
    fetched_at: new Date(lastAttemptAt ?? now).toISOString(),
    source_name: "Curated UK fallback",
    source_url: "https://www.openstreetmap.org/copyright",
    country_code: "GB",
    count: stations.length,
    min_power_kw: minPower,
    stale: true,
    snapshot_age_seconds: null,
    source_updated_at: null,
    note: `${FALLBACK_STATIONS.length} example UK hubs. Station details and availability are unverified.`,
    stations,
  };
}
