import type { Metadata } from "next";

import { SiteHeader } from "@/components/SiteHeader";
import { VehiclesCatalog } from "@/components/VehiclesCatalog";
import { dataset } from "@/lib/data";

export const metadata: Metadata = {
  title: "All UK vehicles",
  description:
    "Browse 200+ EV, petrol, diesel, and hybrid trims across UK brands with prices, efficiency, and lifecycle CO2 estimates.",
  alternates: { canonical: "/vehicles" },
};

export default function VehiclesIndexPage() {
  const makesCount = new Set(dataset.vehicles.map((v) => v.make)).size;

  return (
    <main className="vehicles-shell" id="main-content">
      <SiteHeader
        title="UK vehicle catalog"
        subtitle={`${dataset.vehicles.length} curated trims across ${makesCount} makes. Select any trim for full ownership economics and equivalent comparisons.`}
      />
      <VehiclesCatalog vehicles={dataset.vehicles} />
    </main>
  );
}
