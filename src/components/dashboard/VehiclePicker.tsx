"use client";

import { Check, Search, X } from "lucide-react";
import { useId, useRef, useState } from "react";

import type { Vehicle } from "@/lib/types";
import { naturalCompare, uniqueSorted, vehicleDisplayName } from "@/lib/vehicles";

const PAGE_SIZE = 6;

function searchText(value: string) {
  return value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase()
    .replace(/\bvw\b/g, "volkswagen").replace(/[^a-z0-9]+/g, " ").trim();
}

export function VehiclePicker({ label, vehicles, selected, onSelect }: {
  label: string;
  vehicles: Vehicle[];
  selected: Vehicle | undefined;
  onSelect: (id: string) => void;
}) {
  const titleId = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [query, setQuery] = useState("");
  const [make, setMake] = useState("");
  const [model, setModel] = useState("");
  const [powertrain, setPowertrain] = useState("");
  const [year, setYear] = useState("");
  const [page, setPage] = useState(1);

  const makes = uniqueSorted(vehicles.map((vehicle) => vehicle.make));
  const models = uniqueSorted(vehicles.filter((vehicle) => vehicle.make === make).map((vehicle) => vehicle.model));
  const powertrains = uniqueSorted(vehicles.map((vehicle) => vehicle.powertrain));
  const years = uniqueSorted(vehicles.flatMap(({ available_from_year, available_to_year }) =>
    Array.from({ length: available_to_year - available_from_year + 1 }, (_, i) => available_from_year + i)
  )).reverse();
  const terms = searchText(query).split(" ").filter(Boolean);
  const matches = vehicles.filter((vehicle) => {
    if (make && vehicle.make !== make) return false;
    if (model && vehicle.model !== model) return false;
    if (powertrain && vehicle.powertrain !== powertrain) return false;
    if (year && (Number(year) < vehicle.available_from_year || Number(year) > vehicle.available_to_year)) return false;
    const text = searchText(`${vehicleDisplayName(vehicle)} ${vehicle.powertrain} ${vehicle.model_year}`);
    return terms.every((term) => text.includes(term));
  }).sort((a, b) => naturalCompare(vehicleDisplayName(a), vehicleDisplayName(b)));
  const pageCount = Math.max(1, Math.ceil(matches.length / PAGE_SIZE));
  const start = (page - 1) * PAGE_SIZE;

  function clearFilters() {
    setQuery(""); setMake(""); setModel(""); setPowertrain(""); setYear(""); setPage(1);
    search.current?.focus();
  }

  return (
    <div className="vehicle-picker">
      <span className="vehicle-picker-label">{label}</span>
      <button ref={trigger} type="button" className="vehicle-picker-trigger" aria-haspopup="dialog"
        aria-label={`Change ${label}${selected ? `, ${vehicleDisplayName(selected)}` : ""}`}
        onClick={() => { dialog.current?.showModal(); search.current?.focus(); }}>
        <span>{selected ? vehicleDisplayName(selected) : "Choose a vehicle"}</span>
        <Search size={17} aria-hidden="true" />
      </button>
      <dialog ref={dialog} className="vehicle-picker-dialog" aria-labelledby={titleId}
        onClose={() => trigger.current?.focus()}>
        <div className="vehicle-picker-heading">
          <div>
            <h2 id={titleId}>Choose {label}</h2>
            <p>Search by name or narrow the catalogue by make and model.</p>
          </div>
          <button type="button" aria-label="Close vehicle search" onClick={() => dialog.current?.close()}>
            <X size={20} aria-hidden="true" />
          </button>
        </div>
        <label className="vehicle-picker-search">
          <span>Search make, model or trim</span>
          <input ref={search} type="search" value={query} placeholder="e.g. Golf, EV3 or Model Y"
            onChange={(event) => { setQuery(event.target.value); setPage(1); }}
            onKeyDown={(event) => {
              if (event.key !== "Escape") return;
              event.preventDefault();
              dialog.current?.close();
            }} />
        </label>
        <div className="vehicle-picker-filters">
          <label>Make<select aria-label="Make" value={make} onChange={(event) => { setMake(event.target.value); setModel(""); setPage(1); }}>
            <option value="">All makes</option>
            {makes.map((name) => <option key={name}>{name}</option>)}
          </select></label>
          <label>Model<select aria-label="Model" value={model} disabled={!make} onChange={(event) => { setModel(event.target.value); setPage(1); }}>
            <option value="">{make ? "All models" : "Pick a make"}</option>
            {models.map((name) => <option key={name}>{name}</option>)}
          </select></label>
          <label>Powertrain<select aria-label="Powertrain" value={powertrain} onChange={(event) => { setPowertrain(event.target.value); setPage(1); }}>
            <option value="">All powertrains</option>
            {powertrains.map((value) => <option key={value}>{value}</option>)}
          </select></label>
          <label>Available in<select aria-label="Available in" value={year} onChange={(event) => { setYear(event.target.value); setPage(1); }}>
            <option value="">Any year</option>
            {years.map((value) => <option key={value}>{value}</option>)}
          </select></label>
        </div>
        <div className="vehicle-picker-count">
          <span role="status">{matches.length} {matches.length === 1 ? "trim" : "trims"}</span>
          {query || make || model || year || powertrain ? <button type="button" onClick={clearFilters}>Clear filters</button> : null}
        </div>
        {matches.length ? (
          <ul className="vehicle-picker-results">
            {matches.slice(start, start + PAGE_SIZE).map((vehicle) => (
              <li key={vehicle.id}>
                <button type="button" onClick={() => { onSelect(vehicle.id); dialog.current?.close(); }}>
                  <span><strong>{vehicleDisplayName(vehicle)}</strong><small>{vehicle.powertrain} · {vehicle.model_year} model</small></span>
                  {selected?.id === vehicle.id ? <span className="vehicle-picker-selected"><Check size={16} aria-hidden="true" /> Selected</span> : null}
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="vehicle-picker-empty">No matching trims. Try a shorter name or clear a filter.</p>}
        {pageCount > 1 ? (
          <nav className="vehicle-picker-pages" aria-label="Vehicle results pages">
            <button type="button" disabled={page === 1} onClick={() => setPage(page - 1)}>Previous</button>
            <span aria-live="polite">Page {page} of {pageCount}</span>
            <button type="button" disabled={page === pageCount} onClick={() => setPage(page + 1)}>Next</button>
          </nav>
        ) : null}
      </dialog>
    </div>
  );
}
