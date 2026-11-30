"use client";

import Link from "next/link";
import { useMemo, useState } from "react";

import type { Vehicle } from "@/lib/types";
import { naturalCompare, vehicleDisplayName } from "@/lib/vehicles";

type Props = {
  vehicles: Vehicle[];
};

const POWERTRAINS = ["all", "EV", "Petrol Hybrid", "Petrol", "Diesel"] as const;

export function VehiclesCatalog({ vehicles }: Props) {
  const [query, setQuery] = useState("");
  const [powertrain, setPowertrain] = useState<(typeof POWERTRAINS)[number]>("all");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return vehicles.filter((v) => {
      if (powertrain !== "all" && v.powertrain !== powertrain) return false;
      if (!q) return true;
      const hay = `${v.make} ${v.model} ${v.trim} ${v.segment} ${v.body_style} ${v.model_year}`.toLowerCase();
      return hay.includes(q);
    });
  }, [powertrain, query, vehicles]);

  const grouped = useMemo(() => {
    const map = new Map<string, Vehicle[]>();
    for (const v of filtered) {
      const list = map.get(v.make) ?? [];
      list.push(v);
      map.set(v.make, list);
    }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0], "en-GB"));
  }, [filtered]);

  return (
    <>
      <section className="vehicles-toolbar" aria-label="Filter catalog">
        <label className="vehicles-search-field">
          <span>Search catalog</span>
          <input
            type="search"
            name="catalogQuery"
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search make, model, trim, or segment…"
          />
        </label>
        <div className="vehicles-filter-pills" role="group" aria-label="Filter by powertrain">
          {POWERTRAINS.map((pt) => (
            <button
              key={pt}
              type="button"
              aria-pressed={powertrain === pt}
              className={powertrain === pt ? "filter-pill active" : "filter-pill"}
              onClick={() => setPowertrain(pt)}
            >
              {pt === "all" ? "All powertrains" : pt}
            </button>
          ))}
        </div>
        <p className="vehicles-count" aria-live="polite">
          Showing {filtered.length} of {vehicles.length} trims across {grouped.length} makes
        </p>
      </section>

      {grouped.length === 0 ? (
        <div className="empty-state-card">
          <p>No trims match &ldquo;{query}&rdquo; under {powertrain}.</p>
          <button
            type="button"
            className="secondary-btn"
            onClick={() => {
              setQuery("");
              setPowertrain("all");
            }}
          >
            Reset filters
          </button>
        </div>
      ) : (
        <div className="vehicles-makes">
          {grouped.map(([make, list]) => {
            const sorted = [...list].sort(
              (a, b) =>
                naturalCompare(a.model, b.model) ||
                naturalCompare(a.trim, b.trim)
            );
            return (
              <section className="make-section" key={make}>
                <h2>{make}</h2>
                <ul>
                  {sorted.map((vehicle) => (
                    <li key={vehicle.id}>
                      <Link href={`/vehicles/${vehicle.id}`}>
                        <strong>{vehicleDisplayName(vehicle)}</strong>
                        <span>
                          {vehicle.model_year} · {vehicle.powertrain} ·{" "}
                          £{vehicle.purchase_price_gbp.toLocaleString("en-GB")}
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
