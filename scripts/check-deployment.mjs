#!/usr/bin/env node
// Post-deploy check: the public origin serves the app, and every URL it
// advertises (canonical, robots.txt sitemap, sitemap entries) uses that origin
// and resolves. Usage: node scripts/check-deployment.mjs <origin> [sampleSize]

const origin = (process.argv[2] ?? process.env.DEPLOY_ORIGIN ?? "").replace(/\/+$/, "");
const sampleSize = Number(process.argv[3] ?? 15);

if (!/^https?:\/\//.test(origin)) {
  console.error("Usage: node scripts/check-deployment.mjs https://<origin> [sampleSize]");
  process.exit(2);
}

const failures = [];
const fail = (message) => {
  failures.push(message);
  console.error(`FAIL ${message}`);
};
const pass = (message) => console.log(`ok   ${message}`);

async function get(url, init) {
  const response = await fetch(url, { redirect: "manual", ...init, signal: AbortSignal.timeout(15000) });
  return response;
}

const home = await get(`${origin}/`);
if (home.status !== 200) fail(`/ returned ${home.status}`);
else {
  const html = await home.text();
  const canonical = html.match(/<link[^>]+rel="canonical"[^>]+href="([^"]+)"/)?.[1];
  if (!canonical) fail("homepage has no canonical link");
  else if (!canonical.startsWith(origin)) fail(`canonical ${canonical} is not on ${origin}`);
  else pass(`canonical ${canonical}`);
}

const health = await get(`${origin}/api/health`);
if (health.status !== 200) fail(`/api/health returned ${health.status}`);
else pass(`/api/health ${JSON.stringify(await health.json()).slice(0, 120)}`);

const robots = await get(`${origin}/robots.txt`);
const robotsText = robots.status === 200 ? await robots.text() : "";
const sitemapUrl = robotsText.match(/^Sitemap:\s*(\S+)/im)?.[1];
if (!sitemapUrl) fail("robots.txt has no Sitemap line");
else if (!sitemapUrl.startsWith(origin)) fail(`robots.txt sitemap ${sitemapUrl} is not on ${origin}`);
else pass(`robots.txt sitemap ${sitemapUrl}`);

const sitemap = await get(`${origin}/sitemap.xml`);
const locs = sitemap.status === 200
  ? [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1])
  : [];
if (locs.length === 0) fail("sitemap.xml has no <loc> entries");
const offOrigin = locs.filter((loc) => !loc.startsWith(origin));
if (offOrigin.length) fail(`${offOrigin.length} sitemap URLs are not on ${origin}, e.g. ${offOrigin[0]}`);

const step = Math.max(1, Math.floor(locs.length / sampleSize));
const sample = locs.filter((_, i) => i % step === 0).slice(0, sampleSize);
for (const loc of sample) {
  const response = await get(loc, { method: "HEAD" });
  if (response.status >= 400) fail(`${loc} returned ${response.status}`);
}
if (sample.length) pass(`checked ${sample.length} of ${locs.length} sitemap URLs`);

if (failures.length) {
  console.error(`\n${failures.length} deployment check(s) failed.`);
  process.exit(1);
}
console.log("\nDeployment checks passed.");
