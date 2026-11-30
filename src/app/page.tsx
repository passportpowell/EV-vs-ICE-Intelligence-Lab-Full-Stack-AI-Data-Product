import { Suspense } from "react";

import "./dashboard.css";

import { Dashboard } from "@/components/Dashboard";
import { dataset } from "@/lib/data";
import type { PortfolioDataset } from "@/lib/types";

// The dashboard recomputes results from vehicles and scenarios, and asks the
// advisor API for retrieval, so the precomputed results (~0.9 MB) and the
// RAG corpus and index (~0.45 MB) stay on the server.
const clientDataset: PortfolioDataset = {
  ...dataset,
  scenario_results: [],
  rag_corpus: [],
  rag_index: undefined,
};

export default function Home() {
  return (
    <Suspense fallback={<DashboardFallback />}>
      <Dashboard data={clientDataset} />
    </Suspense>
  );
}

function DashboardFallback() {
  return (
    <main className="dashboard-shell" id="main-content">
      <header className="site-header">
        <div>
          <h1>EV vs ICE Intelligence Lab</h1>
          <p className="site-subtitle">
            UK total cost of ownership, live energy tariffs, and lifecycle emissions.
          </p>
        </div>
      </header>
      <p className="dashboard-loading">Loading comparison lab…</p>
    </main>
  );
}
