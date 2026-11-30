"use client";

import { Activity, BrainCircuit, Code2 } from "lucide-react";
import { useState } from "react";

import { PanelIntro, PanelTitle } from "@/components/dashboard/primitives";
import { cleanFeature, money } from "@/lib/format";
import type {
  ModelReport,
  ScenarioResult,
  SequenceModelReport,
  SignalFeature,
} from "@/lib/types";
import { vehicleDisplayName } from "@/lib/vehicles";

type Props = {
  model: ModelReport;
  sequenceModel?: SequenceModelReport;
  signalProcessing: SignalFeature[];
  selectedRow?: ScenarioResult;
  apiExamples: string[];
};

type LabTab = "ml" | "signals" | "api";

export function IntelligenceLabPanel({
  model,
  sequenceModel,
  signalProcessing,
  selectedRow,
  apiExamples,
}: Props) {
  const [activeTab, setActiveTab] = useState<LabTab>("ml");
  const [selectedEndpoint, setSelectedEndpoint] = useState(
    apiExamples[2] ?? "/api/comparisons?scenario=mixed_household&annualMiles=12000&ownershipYears=5"
  );
  const [apiPreview, setApiPreview] = useState<string | null>(null);
  const [apiLoading, setApiLoading] = useState(false);

  const maxImportance = Math.max(
    ...model.feature_importance.map((f) => f.importance),
    0.01
  );

  async function runApiPreview(endpoint: string) {
    setSelectedEndpoint(endpoint);
    setApiLoading(true);
    try {
      const response = await fetch(endpoint, { cache: "no-store" });
      const data = await response.json();
      setApiPreview(JSON.stringify(data, null, 2).slice(0, 2400));
    } catch {
      setApiPreview('{"error": "Could not load API preview."}');
    } finally {
      setApiLoading(false);
    }
  }

  return (
    <article className="panel panel-full">
      <PanelTitle
        icon={<BrainCircuit size={18} aria-hidden="true" />}
        title="ML Diagnostics, Driving-Cycle Signals & Live REST Surface"
        actions={
          <div className="lab-tabs" role="tablist" aria-label="Intelligence lab views">
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "ml"}
              className={activeTab === "ml" ? "filter-pill active" : "filter-pill"}
              onClick={() => setActiveTab("ml")}
            >
              <BrainCircuit size={14} aria-hidden="true" />
              <span>Random Forest TCO</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "signals"}
              className={activeTab === "signals" ? "filter-pill active" : "filter-pill"}
              onClick={() => setActiveTab("signals")}
            >
              <Activity size={14} aria-hidden="true" />
              <span>SciPy Signals &amp; LSTM</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={activeTab === "api"}
              className={activeTab === "api" ? "filter-pill active" : "filter-pill"}
              onClick={() => {
                setActiveTab("api");
                if (apiPreview === null) void runApiPreview(selectedEndpoint);
              }}
            >
              <Code2 size={14} aria-hidden="true" />
              <span>Live API Probe</span>
            </button>
          </div>
        }
      />

      {activeTab === "ml" ? (
        <div role="tabpanel">
          <PanelIntro>
            Global scikit-learn RandomForestRegressor trained across{" "}
            {model.training_rows.toLocaleString("en-GB")} scenario combinations
            (evaluated on {model.test_rows.toLocaleString("en-GB")} held-out rows).
          </PanelIntro>
          <p className="eval-note">
            <strong>Evaluation scope:</strong> training rows are outputs of this
            project&rsquo;s own cost calculator, so the score shows how closely
            the forest reproduces that calculator, not real-world ownership
            costs. Held-out rows are a random split rather than unseen vehicle
            families.
          </p>
          <div className="ml-grid">
            <div>
              <div className="model-score">
                <div>
                  <span>Test R² score</span>
                  <strong>{model.r2.toFixed(3)}</strong>
                </div>
                <div>
                  <span>MAE (£ / mile)</span>
                  <strong>£{model.mae_gbp_per_mile.toFixed(3)}</strong>
                </div>
              </div>
              {selectedRow ? (
                <div className="selected-model-signal">
                  <span>Active selection · {vehicleDisplayName(selectedRow)}</span>
                  <strong>{money(selectedRow.total_cost_per_mile_gbp)}/mile</strong>
                  <small>
                    {selectedRow.ownership_years}-year total{" "}
                    {money(selectedRow.total_cost_gbp)} ·{" "}
                    {selectedRow.lifecycle_tonnes_co2e} tCO₂e ·{" "}
                    {selectedRow.break_even_miles_vs_segment_ice !== null &&
                    selectedRow.break_even_miles_vs_segment_ice !== undefined
                      ? `Break-even vs segment ICE: ${selectedRow.break_even_miles_vs_segment_ice.toLocaleString("en-GB")} mi`
                      : "Segment ICE baseline"}
                  </small>
                </div>
              ) : null}
            </div>

            <div>
              <div className="importance-list">
                {model.feature_importance.map((item) => (
                  <div className="importance" key={item.feature}>
                    <div className="importance-head">
                      <span>{cleanFeature(item.feature)}</span>
                      <em>{(item.importance * 100).toFixed(1)}%</em>
                    </div>
                    <i style={{ width: `${(item.importance / maxImportance) * 100}%` }} />
                  </div>
                ))}
              </div>
              {model.permutation_importance?.length ? (
                <div className="permutation-block">
                  <p className="permutation-note">
                    Held-out permutation importance (5 repeats, n_jobs=1):{" "}
                    {model.permutation_importance
                      .slice(0, 4)
                      .map((p) => `${cleanFeature(p.feature)} (${p.mean.toFixed(3)})`)
                      .join(" · ")}
                  </p>
                </div>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}

      {activeTab === "signals" ? (
        <div role="tabpanel">
          <PanelIntro>
            SciPy Savitzky-Golay smoothing and jerk RMS extraction over UK driving cycles, paired with a 2-layer PyTorch SequenceLSTM trained to forecast next-second acceleration.
          </PanelIntro>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Drive cycle</th>
                  <th>Avg speed</th>
                  <th>Max speed</th>
                  <th>Stop share</th>
                  <th>Peak accel / decel</th>
                  <th>Jerk RMS</th>
                  <th>Energy stress</th>
                </tr>
              </thead>
              <tbody>
                {signalProcessing.map((sig) => (
                  <tr key={sig.cycle}>
                    <td>
                      <strong>{sig.cycle}</strong>
                      <span>{sig.samples} samples</span>
                    </td>
                    <td>{sig.avg_speed_kph} km/h</td>
                    <td>{sig.max_speed_kph} km/h</td>
                    <td>{sig.stop_share_pct}%</td>
                    <td>
                      +{sig.peak_acceleration_mps2} / {sig.peak_deceleration_mps2} m/s²
                    </td>
                    <td>{sig.jerk_rms}</td>
                    <td>
                      <strong>{sig.energy_stress_score}</strong>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {sequenceModel ? (
            <p className="eval-note">
              <strong>Evaluation scope:</strong> the LSTM is scored on{" "}
              {sequenceModel.test_rows} held-out windows derived from a small set of
              hand-built speed traces (data/raw/driving_cycles.csv), not on
              logged vehicle telemetry.
            </p>
          ) : null}
          {sequenceModel ? (
            <div className="sequence-stats">
              <div>
                <span>Architecture</span>
                <strong>{sequenceModel.framework}</strong>
                <small>{sequenceModel.architecture}</small>
              </div>
              <div>
                <span>Test R² / MAE</span>
                <strong>
                  {sequenceModel.r2.toFixed(3)} / {sequenceModel.mae_mps2.toFixed(3)} m/s²
                </strong>
                <small>
                  {sequenceModel.epochs_trained} epochs · {sequenceModel.training_rows} train seqs
                </small>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {activeTab === "api" ? (
        <div role="tabpanel">
          <PanelIntro>
            Execute any GET endpoint live against the Next.js App Router backend and inspect its response JSON.
          </PanelIntro>
          <div className="api-endpoint-pills">
            {apiExamples.map((ep) => (
              <button
                key={ep}
                type="button"
                className={selectedEndpoint === ep ? "filter-pill active" : "filter-pill"}
                onClick={() => void runApiPreview(ep)}
              >
                {ep.split("?")[0]}
              </button>
            ))}
          </div>
          <code className="api-url">{selectedEndpoint}</code>
          <pre className="api-sample">
            {apiLoading ? "Fetching live JSON…" : apiPreview ?? "Select an endpoint above."}
          </pre>
        </div>
      ) : null}
    </article>
  );
}
