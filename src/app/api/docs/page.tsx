import type { Metadata } from "next";

import { SiteHeader } from "@/components/SiteHeader";
import { SwaggerDocsClient } from "@/components/SwaggerDocsClient";

export const metadata: Metadata = {
  title: "API Reference",
  description:
    "Interactive OpenAPI 3.1 reference for the EV vs ICE Intelligence Lab REST surface.",
  alternates: { canonical: "/api/docs" },
};

export default function ApiDocsPage() {
  return (
    <main className="api-docs-shell" id="main-content">
      <SiteHeader
        title="REST API Reference"
        subtitle="OpenAPI 3.1 contract powering the comparison dashboard and external integrations."
      />
      <p className="api-docs-intro">
        Every endpoint that powers the dashboard is directly callable. Download or inspect the raw specification at{" "}
        <a href="/api/openapi.json">/api/openapi.json</a>.
      </p>
      <SwaggerDocsClient />
    </main>
  );
}
