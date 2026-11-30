"use client";

import Script from "next/script";
import { useEffect, useState } from "react";

type SwaggerPreset = unknown;
type SwaggerUIBundleFn = ((opts: Record<string, unknown>) => unknown) & {
  presets: { apis: SwaggerPreset };
};

declare global {
  interface Window {
    SwaggerUIBundle?: SwaggerUIBundleFn;
    SwaggerUIStandalonePreset?: SwaggerPreset;
    ui?: unknown;
  }
}

export function SwaggerDocsClient() {
  const [bundleReady, setBundleReady] = useState(false);
  const [presetReady, setPresetReady] = useState(false);

  useEffect(() => {
    const bundle = window.SwaggerUIBundle;
    const preset = window.SwaggerUIStandalonePreset;
    if (!bundleReady || !presetReady || !bundle || !preset) return;

    window.ui = bundle({
      url: "/api/openapi.json",
      dom_id: "#swagger-ui",
      deepLinking: true,
      docExpansion: "list",
      presets: [bundle.presets.apis, preset],
      layout: "BaseLayout",
      tryItOutEnabled: true,
      defaultModelsExpandDepth: -1,
    });
  }, [bundleReady, presetReady]);

  return (
    <>
      <link
        rel="stylesheet"
        href="https://unpkg.com/swagger-ui-dist@5.31.0/swagger-ui.css"
      />
      <div id="swagger-ui" aria-live="polite">
        {!bundleReady || !presetReady ? (
          <p className="api-docs-loading">Loading interactive API explorer…</p>
        ) : null}
      </div>
      <Script
        src="https://unpkg.com/swagger-ui-dist@5.31.0/swagger-ui-bundle.js"
        strategy="afterInteractive"
        onLoad={() => setBundleReady(true)}
        onReady={() => setBundleReady(true)}
      />
      <Script
        src="https://unpkg.com/swagger-ui-dist@5.31.0/swagger-ui-standalone-preset.js"
        strategy="afterInteractive"
        onLoad={() => setPresetReady(true)}
        onReady={() => setPresetReady(true)}
      />
    </>
  );
}
