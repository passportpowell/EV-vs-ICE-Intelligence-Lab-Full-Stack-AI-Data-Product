"use client";

import { Map as MapIcon, ScanEye, Table2, Zap } from "lucide-react";
import Script from "next/script";
import { useEffect, useMemo, useRef, useState } from "react";

import type { ChargingStation, ChargingStationsFeed } from "@/lib/openchargemap";
import type { CvModelReport } from "@/lib/types";

type LeafletNamespace = {
  map: (
    el: HTMLElement,
    opts?: { center?: [number, number]; zoom?: number }
  ) => LeafletMap;
  tileLayer: (
    url: string,
    opts?: { attribution?: string; maxZoom?: number; subdomains?: string; [key: string]: unknown }
  ) => { addTo: (map: LeafletMap) => void };
  circleMarker: (
    latlng: [number, number],
    opts?: Record<string, unknown>
  ) => LeafletMarker;
  layerGroup: () => LeafletLayerGroup;
};

type LeafletMap = {
  setView: (latlng: [number, number], zoom: number) => LeafletMap;
  fitBounds: (bounds: Array<[number, number]>) => void;
  remove: () => void;
};

type LeafletMarker = {
  bindPopup: (html: string) => LeafletMarker;
  addTo: (target: LeafletMap | LeafletLayerGroup) => LeafletMarker;
};

type LeafletLayerGroup = {
  addTo: (map: LeafletMap) => LeafletLayerGroup;
  clearLayers: () => void;
};

declare global {
  interface Window {
    L?: LeafletNamespace;
  }
}

const COLOR_BY_POWER: Array<{ min: number; color: string; label: string }> = [
  { min: 200, color: "#0f766e", label: "200+ kW (Ultra-rapid)" },
  { min: 100, color: "#1d4ed8", label: "100–199 kW (Rapid)" },
  { min: 50, color: "#b45309", label: "50–99 kW" },
  { min: 7, color: "#334155", label: "7–49 kW" },
  { min: 0, color: "#64748b", label: "Unspecified" },
];

const POWER_FILTERS = [
  { label: "All power", minKw: 0 },
  { label: "50+ kW Rapid", minKw: 50 },
  { label: "100+ kW", minKw: 100 },
  { label: "200+ kW Ultra", minKw: 200 },
] as const;

const MAX_UPLOAD_BYTES = 2 * 1024 * 1024;

function colorForPower(power: number): string {
  return COLOR_BY_POWER.find((band) => power >= band.min)?.color ?? "#334155";
}

type ChargingMapProps = {
  cvModel?: CvModelReport;
};

type LiveCvPrediction = {
  predicted: string;
  confidence: number;
  probabilities: Record<string, number>;
  inference_ms: number;
};

export function ChargingMap({ cvModel }: ChargingMapProps) {
  const mapRef = useRef<LeafletMap | null>(null);
  const layerRef = useRef<LeafletLayerGroup | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [feed, setFeed] = useState<ChargingStationsFeed | null>(null);
  const [leafletReady, setLeafletReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(true);
  const [minPowerKw, setMinPowerKw] = useState<number>(0);
  const [stationSearch, setStationSearch] = useState("");
  const [viewMode, setViewMode] = useState<"map" | "table">("map");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const url = "/api/charging-stations?minPowerKw=0&limit=2000";

    async function readFeed(requestUrl: string): Promise<ChargingStationsFeed> {
      const response = await fetch(requestUrl, { signal });
      if (!response.ok) throw new Error(`Charging response ${response.status}`);
      return response.json();
    }

    async function loadStations() {
      try {
        const snapshot = await readFeed(`${url}&snapshot=1`);
        if (!signal.aborted) setFeed(snapshot);
      } catch {
        // The regular request can still recover if the snapshot request failed.
      }
      if (signal.aborted) return;
      try {
        const updated = await readFeed(url);
        if (!signal.aborted) setFeed(updated);
      } catch {
        if (!signal.aborted) setError("Could not check for updated charging stations.");
      } finally {
        if (!signal.aborted) setRefreshing(false);
      }
    }

    void loadStations();
    return () => controller.abort();
  }, []);

  const filteredStations = useMemo(() => {
    if (!feed) return [];
    const q = stationSearch.trim().toLowerCase();
    return feed.stations.filter((station) => {
      if (minPowerKw > 0 && station.max_power_kw < minPowerKw) return false;
      if (!q) return true;
      const haystack = `${station.title} ${station.operator} ${station.town} ${station.postcode}`.toLowerCase();
      return haystack.includes(q);
    });
  }, [feed, minPowerKw, stationSearch]);

  useEffect(() => {
    if (viewMode !== "map" || !leafletReady || !feed || !containerRef.current) return;
    const L = window.L;
    if (!L) return;

    if (!mapRef.current) {
      mapRef.current = L.map(containerRef.current, {
        center: [54.6, -3.5],
        zoom: 5,
      });
      L.tileLayer(
        "https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}{r}.png",
        {
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors &copy; <a href="https://carto.com/attributions">CARTO</a>',
          maxZoom: 19,
          subdomains: "abcd",
        }
      ).addTo(mapRef.current);
      layerRef.current = L.layerGroup().addTo(mapRef.current);
    }

    const layer = layerRef.current;
    if (!layer) return;
    layer.clearLayers();

    filteredStations.forEach((station) => {
      const marker = L.circleMarker([station.lat, station.lng], {
        radius: station.max_power_kw >= 200 ? 7 : 5,
        color: colorForPower(station.max_power_kw),
        fillColor: colorForPower(station.max_power_kw),
        fillOpacity: 0.78,
        weight: 1.5,
      });
      marker.bindPopup(buildPopup(station));
      marker.addTo(layer);
    });
  }, [feed, filteredStations, leafletReady, viewMode]);

  useEffect(() => {
    if (viewMode !== "map" && mapRef.current) {
      mapRef.current.remove();
      mapRef.current = null;
      layerRef.current = null;
    }
  }, [viewMode]);

  useEffect(() => {
    return () => {
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
        layerRef.current = null;
      }
    };
  }, []);

  // ----- CV connector classifier -----
  const cvSamples = useMemo(() => {
    if (!cvModel) return [];
    const seen = new Set<string>();
    return cvModel.sample_predictions.filter((s) => {
      if (seen.has(s.label)) return false;
      seen.add(s.label);
      return true;
    });
  }, [cvModel]);

  const [activeCvSampleUrl, setActiveCvSampleUrl] = useState<string>(
    cvSamples[0]?.url ?? ""
  );
  const [cvPrediction, setCvPrediction] = useState<LiveCvPrediction | null>(null);
  const [cvError, setCvError] = useState<string | null>(null);
  const activeCvSample = useMemo(
    () => cvSamples.find((s) => s.url === activeCvSampleUrl) ?? cvSamples[0],
    [activeCvSampleUrl, cvSamples]
  );

  const [uploadedImageUrl, setUploadedImageUrl] = useState<string | null>(null);

  useEffect(() => {
    return () => {
      if (uploadedImageUrl) {
        URL.revokeObjectURL(uploadedImageUrl);
      }
    };
  }, [uploadedImageUrl]);

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCvError(null);

    if (file.type && file.type !== "image/png") {
      setCvError("Please select a PNG image file (image/png).");
      return;
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      setCvError("PNG upload exceeds the 2 MB size limit.");
      return;
    }

    setCvPrediction(null);
    try {
      const url = URL.createObjectURL(file);
      setUploadedImageUrl((prev) => {
        if (prev) URL.revokeObjectURL(prev);
        return url;
      });
      setActiveCvSampleUrl("");
      const response = await fetch("/api/cv/classify-connector", {
        method: "POST",
        headers: { "Content-Type": "image/png" },
        body: file,
      });
      if (!response.ok) {
        const errJson = await response.json().catch(() => ({}));
        throw new Error(errJson.error ?? `Upload classification failed (${response.status})`);
      }
      const data = (await response.json()) as LiveCvPrediction;
      setCvPrediction(data);
    } catch (err: unknown) {
      setCvError(err instanceof Error ? err.message : String(err));
    }
  }

  useEffect(() => {
    if (!activeCvSample || !activeCvSampleUrl) return;
    let active = true;
    const sampleId = activeCvSample.url
      .split("/")
      .pop()
      ?.replace(/\.png$/, "");
    if (!sampleId) return;
    fetch(`/api/cv/classify-connector?sample=${encodeURIComponent(sampleId)}`, {
      cache: "no-store",
    })
      .then(async (response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return (await response.json()) as LiveCvPrediction;
      })
      .then((payload) => {
        if (!active) return;
        setCvPrediction(payload);
        setCvError(null);
      })
      .catch((err: unknown) => {
        if (active) setCvError(err instanceof Error ? err.message : String(err));
      });
    return () => {
      active = false;
    };
  }, [activeCvSample, activeCvSampleUrl]);

  const sortedCvProbs = useMemo(() => {
    if (!cvPrediction) return [];
    return Object.entries(cvPrediction.probabilities).sort(
      (a, b) => b[1] - a[1]
    );
  }, [cvPrediction]);

  const stats = useMemo(() => {
    if (!feed) return null;
    const stations = filteredStations;
    const total = stations.length;
    const avgPower =
      total > 0
        ? stations.reduce((sum, s) => sum + s.max_power_kw, 0) / total
        : 0;
    const operatorCounts = new Map<string, number>();
    for (const station of stations) {
      operatorCounts.set(
        station.operator,
        (operatorCounts.get(station.operator) ?? 0) + 1
      );
    }
    const topOperator =
      Array.from(operatorCounts.entries()).sort((a, b) => b[1] - a[1])[0] ?? [
        "—",
        0,
      ];
    const ultra = stations.filter((s) => s.max_power_kw >= 200).length;
    return {
      total,
      avgPower: Math.round(avgPower),
      ultra,
      topOperator: topOperator[0],
      topOperatorCount: topOperator[1],
    };
  }, [feed, filteredStations]);

  return (
    <article className="panel panel-full">
      <div className="panel-title-row">
        <div className="panel-title">
          <Zap size={18} aria-hidden="true" />
          <h2>UK Charging Coverage</h2>
        </div>
        <div className="panel-title-actions" role="group" aria-label="Charging display mode">
          <button
            type="button"
            className={viewMode === "map" ? "filter-pill active" : "filter-pill"}
            aria-pressed={viewMode === "map"}
            onClick={() => setViewMode("map")}
          >
            <MapIcon size={14} aria-hidden="true" />
            <span>Map view</span>
          </button>
          <button
            type="button"
            className={viewMode === "table" ? "filter-pill active" : "filter-pill"}
            aria-pressed={viewMode === "table"}
            onClick={() => setViewMode("table")}
          >
            <Table2 size={14} aria-hidden="true" />
            <span>Station table</span>
          </button>
        </div>
      </div>

      <p className="panel-intro">
        Search by town, postcode or operator, or narrow by charger power. Check the operator for current availability.
      </p>

      <p className="charging-note" role="status">
        {feed ? (
          <>
            {feed.snapshot_age_seconds == null ? (
              feed.note
            ) : (
              <>
                {feed.stale ? "Older snapshot" : "Recent snapshot"} from{" "}
                <a href={feed.source_url} rel="noopener noreferrer" target="_blank">{feed.source_name}</a>.
                {" "}Fetched <time dateTime={feed.fetched_at}>{new Date(feed.fetched_at).toLocaleString("en-GB")}</time>.
                {feed.source_updated_at ? <> Source data as of <time dateTime={feed.source_updated_at}>{new Date(feed.source_updated_at).toLocaleString("en-GB")}</time>.</> : null}
              </>
            )}
            {refreshing ? " Checking for an updated directory..." : feed.snapshot_age_seconds == null && !error ? " No recent directory was available." : ""}
          </>
        ) : refreshing ? "Getting the available station list..." : null}
        {error ? ` ${error}` : ""}
      </p>

      <div className="charging-controls">
        <div className="power-filter-group" role="group" aria-label="Minimum charger power">
          {POWER_FILTERS.map((f) => (
            <button
              key={f.minKw}
              type="button"
              aria-pressed={minPowerKw === f.minKw}
              className={minPowerKw === f.minKw ? "filter-pill active" : "filter-pill"}
              onClick={() => setMinPowerKw(f.minKw)}
            >
              {f.label}
            </button>
          ))}
        </div>
        <label className="charging-search">
          <span className="sr-only">Filter stations by town, operator, or postcode</span>
          <input
            type="search"
            name="stationSearch"
            autoComplete="off"
            value={stationSearch}
            onChange={(e) => setStationSearch(e.target.value)}
            placeholder="Filter by town, postcode, or operator…"
          />
        </label>
      </div>

      <div className="charging-legend" aria-label="Marker legend">
        {COLOR_BY_POWER.map((band) => (
          <span key={band.label}>
            <i style={{ background: band.color }} aria-hidden="true" />
            {band.label}
          </span>
        ))}
      </div>

      <div className="charging-grid">
        <div className="charging-stats">
          {stats ? (
            <>
              <div>
                <span>Matching sites</span>
                <strong>{stats.total}</strong>
              </div>
              <div>
                <span>Avg power</span>
                <strong>{stats.avgPower} kW</strong>
              </div>
              <div>
                <span>Ultra-rapid</span>
                <strong>{stats.ultra}</strong>
              </div>
              <div>
                <span>Top operator</span>
                <strong>{stats.topOperator}</strong>
                <small>{stats.topOperatorCount} sites</small>
              </div>
            </>
          ) : (
            <div className="charging-loading">Loading UK charge points…</div>
          )}
        </div>

        {viewMode === "map" ? (
          <div className="charging-map" ref={containerRef} role="region" aria-label="UK charging stations interactive map">
            {!leafletReady ? <p className="charging-note">Loading the map. Use Station table to browse while it loads.</p> : null}
          </div>
        ) : (
          <div className="table-wrap station-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Site</th>
                  <th>Operator</th>
                  <th>Location</th>
                  <th>Max kW</th>
                  <th>Connectors</th>
                  <th>Last verified</th>
                </tr>
              </thead>
              <tbody>
                {filteredStations.slice(0, 60).map((s) => (
                  <tr key={s.source_url}>
                    <td>
                      <strong>{s.title}</strong>
                    </td>
                    <td>{s.operator}</td>
                    <td>{[s.town, s.postcode].filter(Boolean).join(" · ") || "UK"}</td>
                    <td>{s.max_power_kw > 0 ? `${s.max_power_kw} kW` : "Unspecified"}</td>
                    <td>
                      {s.connectors.map((c) => `${c.type} (${c.power_kw} kW × ${c.quantity})`).join(", ")}
                    </td>
                    <td>{s.last_verified ? new Date(s.last_verified).toLocaleDateString("en-GB") : "Unknown"}</td>
                  </tr>
                ))}
                {filteredStations.length === 0 ? (
                  <tr>
                    <td colSpan={6}>{!feed && refreshing ? "Loading stations..." : "No charging stations match the active filters."}</td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {cvModel && cvSamples.length > 0 ? (
        <details className="connector-details">
          <summary>
            <ScanEye size={15} aria-hidden="true" /> Identify a connector type (ONNX Vision CNN)
          </summary>
          <p className="connector-help">
            Stations on the map use different plug types — Type 2 for AC home
            charging, CCS for most rapid DC, CHAdeMO for older Nissan / Toyota
            EVs, Tesla NACS, or a domestic 3-pin trickle. Pick a silhouette
            below or upload a PNG (max 2 MB) to classify it via{" "}
            <code>/api/cv/classify-connector</code> ({cvModel.framework},{" "}
            {cvModel.parameters.toLocaleString("en-GB")} params,{" "}
            {(cvModel.accuracy * 100).toFixed(0)}% validation accuracy).
          </p>
          <p className="eval-note">
            <strong>Evaluation scope:</strong> the classifier was trained and
            validated on synthetic connector drawings, so that accuracy does not
            describe real photos. Treat predictions on uploaded images as a demo
            until it is tested on independently sourced connector photographs.
          </p>
          <div className="connector-grid">
            <div className="connector-samples">
              {cvSamples.map((sample) => (
                <button
                  className={
                    sample.url === activeCvSampleUrl
                      ? "connector-sample active"
                      : "connector-sample"
                  }
                  key={sample.url}
                  onClick={() => {
                    setUploadedImageUrl((prev) => {
                      if (prev) URL.revokeObjectURL(prev);
                      return null;
                    });
                    setActiveCvSampleUrl(sample.url);
                  }}
                  type="button"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={sample.url}
                    alt={`${sample.label} silhouette`}
                    width={56}
                    height={56}
                  />
                  <span>{sample.label}</span>
                </button>
              ))}

              <label
                className="connector-sample connector-upload-btn"
                title="Upload a PNG image of an EV connector to test ONNX model inference"
              >
                <input
                  type="file"
                  accept="image/png"
                  onChange={handleFileUpload}
                  className="sr-only"
                />
                <span className="upload-icon" aria-hidden="true">+</span>
                <span>Upload PNG</span>
              </label>
            </div>
            <div className="connector-prediction" aria-live="polite">
              {cvError ? (
                <p className="cv-error">{cvError}</p>
              ) : cvPrediction ? (
                <>
                  <div className="connector-headline">
                    {uploadedImageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={uploadedImageUrl}
                        alt="Uploaded connector preview"
                        className="connector-uploaded-preview"
                        width={44}
                        height={44}
                      />
                    ) : null}
                    <div>
                      <span>Top prediction</span>
                      <strong>{cvPrediction.predicted}</strong>
                      <em>
                        {(cvPrediction.confidence * 100).toFixed(1)}% ·{" "}
                        {cvPrediction.inference_ms.toFixed(1)} ms inference
                      </em>
                    </div>
                  </div>
                  <ul className="cv-probs">
                    {sortedCvProbs.map(([label, prob]) => (
                      <li key={label}>
                        <span>{label}</span>
                        <i style={{ width: `${prob * 100}%` }} />
                        <em>{(prob * 100).toFixed(1)}%</em>
                      </li>
                    ))}
                  </ul>
                </>
              ) : (
                <p className="cv-loading">Running ONNX inference…</p>
              )}
            </div>
          </div>
        </details>
      ) : null}

      <link
        rel="stylesheet"
        href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"
        integrity="sha256-p4NxAoJBhIIN+hmNHrzRCf9tD/miZyoHS5obTRR9BMY="
        crossOrigin=""
      />
      <Script
        src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"
        integrity="sha256-20nQCchB9co0qIjJZRGuk2/Z9VM+kNiyxNV1lvTlZBo="
        crossOrigin=""
        strategy="afterInteractive"
        onLoad={() => setLeafletReady(true)}
      />
    </article>
  );
}

function buildPopup(station: ChargingStation): string {
  const connectorList = station.connectors
    .map(
      (c) =>
        `${escapeHtml(c.type)} · ${c.power_kw} kW × ${c.quantity}`
    )
    .join("<br />");
  return `
    <strong>${escapeHtml(station.title)}</strong><br />
    <span style="color:#4b5952">${escapeHtml(station.operator)} · ${escapeHtml(
      station.town || station.postcode
    )}</span><br />
    <span style="color:#0f766e;font-weight:700">Max ${station.max_power_kw} kW</span><br />
    ${connectorList}
  `;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
