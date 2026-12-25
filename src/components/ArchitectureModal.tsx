"use client";

import { Cpu, Database, Layers, Network, X } from "lucide-react";
import { useEffect, useRef } from "react";

type Props = {
  isOpen: boolean;
  onClose: () => void;
};

export function ArchitectureModal({ isOpen, onClose }: Props) {
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const windowRef = useRef<HTMLDivElement | null>(null);
  const previouslyFocusedRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!isOpen) return;

    previouslyFocusedRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    document.body.style.overflow = "hidden";

    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
        return;
      }
      if (e.key === "Tab" && windowRef.current) {
        const focusable = Array.from(
          windowRef.current.querySelectorAll<HTMLElement>(
            'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
          )
        ).filter((el) => !el.hasAttribute("disabled"));
        if (focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = "";
      previouslyFocusedRef.current?.focus();
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="arch-modal-overlay"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-labelledby="arch-title"
    >
      <div
        className="arch-modal-window"
        ref={windowRef}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="arch-modal-header">
          <div>
            <h2 id="arch-title">System Lineage &amp; Data Pipeline</h2>
            <p className="arch-modal-subtitle">
              Full-stack ingestion, Python ML &amp; signal processing, SQLite provenance, and Next.js App Router delivery.
            </p>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            className="arch-modal-close"
            onClick={onClose}
            aria-label="Close architecture modal"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </header>

        <div className="arch-modal-content">
          <p className="arch-modal-intro">
            This project is engineered as an end-to-end reproducible data product. Real government and market datasets are ingested, validated, transformed into analytical and SQLite formats, modeled with machine learning, and served through a low-latency App Router interface.
          </p>

          <div className="arch-pipeline-flow">
            <div className="arch-stage">
              <div className="arch-stage-header">
                <Database size={18} className="arch-stage-icon" aria-hidden="true" />
                <h3>1. Ingestion Layer</h3>
              </div>
              <ul className="arch-stage-items">
                <li>
                  <strong>GOV.UK / DESNZ:</strong> Weekly road fuel CSV endpoint (petrol &amp; diesel live pump prices).
                </li>
                <li>
                  <strong>National Grid ESO:</strong> Half-hourly real-time carbon intensity and fuel generation mix API.
                </li>
                <li>
                  <strong>OpenStreetMap &amp; OpenChargeMap:</strong> Live charging infrastructure registry with kW power bands.
                </li>
                <li>
                  <strong>DVLA &amp; VCA:</strong> Registration enquiry API + official car fuel and CO₂ emissions catalogs.
                </li>
                <li>
                  <strong>UK EV Energy Tariffs:</strong> Curated multi-supplier time-of-use and live Octopus Energy rates.
                </li>
              </ul>
            </div>

            <div className="arch-stage">
              <div className="arch-stage-header">
                <Cpu size={18} className="arch-stage-icon" aria-hidden="true" />
                <h3>2. Python Pipeline &amp; ML</h3>
              </div>
              <ul className="arch-stage-items">
                <li>
                  <strong>Pandas &amp; Pandera:</strong> Schema validation, upstream fuel-cycle factors (Well-to-Wheel), and TCO amortization.
                </li>
                <li>
                  <strong>SciPy Signal Processing:</strong> Savitzky-Golay smoothing and jerk RMS analysis over WLTP drive cycles.
                </li>
                <li>
                  <strong>Scikit-Learn Surrogate Model:</strong> RandomForestRegressor trained on 120k synthetic scenario rows with single-thread permutation importance.
                </li>
                <li>
                  <strong>PyTorch &amp; ONNX:</strong> SequenceLSTM drive-cycle predictor + ConnectorCNN exported to ONNX for Node.js inference.
                </li>
              </ul>
            </div>

            <div className="arch-stage">
              <div className="arch-stage-header">
                <Layers size={18} className="arch-stage-icon" aria-hidden="true" />
                <h3>3. Generated Artifacts</h3>
              </div>
              <ul className="arch-stage-items">
                <li>
                  <strong>SQLite Database:</strong> <code>data/processed/ev_ice_comparison.sqlite</code> relational schema with source registry &amp; provenance tracking.
                </li>
                <li>
                  <strong>Production JSON:</strong> Static portfolio dataset embedded directly for instant initial render.
                </li>
                <li>
                  <strong>RAG Knowledge Corpus:</strong> Inverted TF-IDF + TruncatedSVD semantic neighbour index over 240+ documents.
                </li>
              </ul>
            </div>

            <div className="arch-stage">
              <div className="arch-stage-header">
                <Network size={18} className="arch-stage-icon" aria-hidden="true" />
                <h3>4. Next.js App Router</h3>
              </div>
              <ul className="arch-stage-items">
                <li>
                  <strong>200+ Static Pages:</strong> SSG dynamic routing for individual vehicle economics with schema.org <code>Car</code> JSON-LD.
                </li>
                <li>
                  <strong>REST API Endpoints:</strong> OpenAPI 3.1 documented routes for health, scenarios, comparisons, tariffs, CV, and RAG.
                </li>
                <li>
                  <strong>Agentic Advisor:</strong> Deterministic 5-step reasoning agent evaluated against active dashboard assumptions.
                </li>
                <li>
                  <strong>Interactive UI:</strong> Recharts scatter plots, Leaflet map with OpenStreetMap tiles + accessible table view, and drag/upload plug inference.
                </li>
              </ul>
            </div>
          </div>

          <div className="arch-modal-specs">
            <div className="arch-spec-card">
              <span>Primary Engine</span>
              <strong>Python 3.11+ &amp; Next.js 16</strong>
            </div>
            <div className="arch-spec-card">
              <span>ML Surrogate</span>
              <strong>Random Forest &amp; PyTorch LSTM</strong>
            </div>
            <div className="arch-spec-card">
              <span>ONNX Runtime</span>
              <strong>Server-side Node.js Inference</strong>
            </div>
            <div className="arch-spec-card">
              <span>Verification</span>
              <strong>TypeScript Strict · ESLint · Vitest</strong>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
