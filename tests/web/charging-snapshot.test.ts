import { afterEach, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

it("serves a labelled example list without waiting for an upstream", async () => {
  const fetcher = vi.fn();
  vi.stubGlobal("fetch", fetcher);
  const { fetchChargingStations } = await import("@/lib/openchargemap");

  const feed = await fetchChargingStations({ snapshotOnly: true, minPowerKw: 200, limit: 2 });
  expect(fetcher).not.toHaveBeenCalled();
  expect(feed.stale).toBe(true);
  expect(feed.snapshot_age_seconds).toBeNull();
  expect(feed.stations).toHaveLength(2);
  expect(feed.stations.every((station) => station.max_power_kw >= 200)).toBe(true);
});

it("shares a complete snapshot across requested limits and power filters", async () => {
  vi.stubEnv("OPENCHARGEMAP_API_KEY", "");
  const observed = new Date().toISOString();
  const fetcher = vi.fn(async () => Response.json({
    osm3s: { timestamp_osm_base: observed },
    elements: [
      { type: "node", id: 1, lat: 52, lon: 0, tags: { "socket:type2_combo:output": "150 kW" } },
      { type: "node", id: 2, lat: 54, lon: 0, tags: { "socket:type2:output": "22 kW" } },
    ],
  }));
  vi.stubGlobal("fetch", fetcher);
  const { fetchChargingStations } = await import("@/lib/openchargemap");
  const [small, large] = await Promise.all([
    fetchChargingStations({ minPowerKw: 100, limit: 1 }),
    fetchChargingStations({ minPowerKw: 0, limit: 10 }),
  ]);
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(small.stations.map(({ id }) => id)).toEqual([1]);
  expect(large.stations.map(({ id }) => id)).toEqual([1, 2]);
  expect(large.source_updated_at).toBe(observed);
  expect(large.stale).toBe(false);
});
