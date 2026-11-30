import type { MetadataRoute } from "next";

import { dataset } from "@/lib/data";
import { getSiteUrl } from "@/lib/http";

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getSiteUrl();
  const generated = dataset.generated_at
    ? new Date(dataset.generated_at)
    : new Date();

  const staticEntries: MetadataRoute.Sitemap = [
    {
      url: `${baseUrl}/`,
      lastModified: generated,
      changeFrequency: "weekly",
      priority: 1,
    },
    {
      url: `${baseUrl}/vehicles`,
      lastModified: generated,
      changeFrequency: "weekly",
      priority: 0.9,
    },
    {
      url: `${baseUrl}/api/docs`,
      lastModified: generated,
      changeFrequency: "monthly",
      priority: 0.5,
    },
  ];

  const vehicleEntries: MetadataRoute.Sitemap = dataset.vehicles.map(
    (vehicle) => ({
      url: `${baseUrl}/vehicles/${vehicle.id}`,
      lastModified: generated,
      changeFrequency: "monthly",
      priority: vehicle.uk_market_status === "current" ? 0.7 : 0.5,
    })
  );

  return [...staticEntries, ...vehicleEntries];
}
