import { expect, test } from "@playwright/test";

test.describe("Dashboard happy path", () => {
  test("opens to a focused comparison and discloses the breakdown on demand", async ({ page }) => {
    await page.goto("/");

    await expect(page.getByRole("heading", { name: "Compare two vehicles" })).toBeVisible();
    await expect(page.getByRole("button", { name: /Change Vehicle A.*MG4/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /Change Vehicle B.*Golf/ })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Estimated ownership cost/ })).toBeVisible();
    await expect(page.getByRole("table")).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Vehicle rankings" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "UK Charging Coverage" })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Ask the dataset" })).toHaveCount(0);

    await page.getByText("Cost and emissions breakdown", { exact: true }).click();
    await expect(page.getByRole("rowheader", { name: /Total cost over/ })).toBeVisible();
    await expect(page.getByRole("link", { name: "Passport Powell Card" }))
      .toHaveAttribute("href", "https://www.passportpowell.com/card");
  });

  test("retains a shared pair when switching views and reloading", async ({ page }) => {
    await page.goto("/");
    const first = page.getByRole("button", { name: /Change Vehicle A/ });
    await first.click();
    const search = page.getByRole("searchbox", { name: "Search make, model or trim" });
    await expect(search).toBeFocused();
    await search.fill("Tesla Model 3 RWD");
    await page.getByRole("button", { name: /Tesla Model 3 RWD EV/ }).click();
    await expect(first).toBeFocused();
    await expect(page).toHaveURL(/a=tesla-model-3-rwd/);
    await page.getByRole("link", { name: "Explore", exact: true }).click();
    await expect(page.getByRole("heading", { name: "Vehicle rankings" })).toBeVisible();
    await expect(page.getByRole("heading", { name: /Cost vs Lifecycle/ })).toHaveCount(0);
    await page.getByText("Show cost and emissions charts", { exact: true }).click();
    await expect(page.getByRole("heading", { name: /Cost vs Lifecycle/ })).toBeVisible();
    await page.goBack();
    await expect(first).toContainText("Tesla Model 3 RWD");
    await page.reload();
    await expect(first).toContainText("Tesla Model 3 RWD");
  });

  test("narrows by make and model and keeps the pair and costs across dashboard views", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /Change Vehicle B/ }).click();
    const picker = page.getByRole("dialog", { name: "Choose Vehicle B" });
    await picker.getByRole("combobox", { name: "Make" }).selectOption("Skoda");
    await picker.getByRole("combobox", { name: "Model" }).selectOption("Elroq");
    await expect(picker.getByRole("status")).toHaveText("1 trim");
    await picker.getByRole("button", { name: /Skoda Elroq SE L 60/ }).click();
    await page.getByText("Cost and emissions breakdown", { exact: true }).click();
    const annual = page.getByRole("row", { name: /Energy or fuel per year/ }).getByRole("cell");
    await expect(annual).toHaveCount(3);
    const costs = await annual.allTextContents();
    for (const view of ["Energy", "Explore", "Charging", "Lab"]) {
      await page.getByRole("link", { name: view, exact: true }).click();
      await expect(page.getByRole("complementary", { name: "Current comparison" })).toContainText("Skoda Elroq SE L 60");
      if (view === "Energy") {
        const selected = page.getByRole("region", { name: "Annual energy costs for your vehicles" });
        await expect(selected).toContainText(`${costs[0]}/yr`);
        await expect(selected).toContainText(`${costs[1]}/yr`);
        await expect(page.getByRole("heading", { name: /Annual energy cost.*EV vs petrol/ })).toHaveCount(0);
      }
    }
  });

  test("scenario and preset selection updates the URL", async ({ page }) => {
    await page.goto("/");

    const scenarioSelect = page.getByLabel("Scenario", { exact: true });
    await scenarioSelect.selectOption("city_commuter");

    await expect(page).toHaveURL(/scenario=city_commuter/);
    await expect(scenarioSelect).toHaveValue("city_commuter");

    await page.getByText("More assumptions and presets", { exact: true }).click();
    await page.getByRole("button", { name: /Fleet \/ High-Mileage/i }).click();
    await expect(page).toHaveURL(/miles=18000/);
  });

  test("charging coverage supports accessible station table toggle and power filters", async ({ page }) => {
    await page.goto("/?view=charging");

    await page.getByRole("button", { name: "200+ kW Ultra" }).click();
    await page.getByRole("button", { name: "Station table" }).click();
    await expect(page.getByRole("columnheader", { name: "Max kW" })).toBeVisible();
    await expect(page.getByRole("columnheader", { name: "Last verified" })).toBeVisible();
  });

  test("agent advisor returns a recommendation", async ({ page }) => {
    await page.goto("/?view=lab");

    const agentInput = page.getByLabel("Agent question");
    await agentInput.fill("low cost EV for 8000 miles a year");
    await page.getByRole("button", { name: "Ask" }).click();

    await expect(page.locator(".agent-answer")).not.toBeEmpty({
      timeout: 5_000,
    });
  });
});

test.describe("API surface", () => {
  test("/api/health returns ok", async ({ request }) => {
    const response = await request.get("/api/health");
    expect(response.ok()).toBeTruthy();
    const payload = await response.json();
    expect(payload.status).toBe("ok");
    expect(payload.vehicle_count).toBeGreaterThan(100);
  });

  test("/api/openapi.json documents all endpoints", async ({ request }) => {
    const response = await request.get("/api/openapi.json");
    expect(response.ok()).toBeTruthy();
    const spec = await response.json();
    expect(spec.openapi).toMatch(/^3\.1/);
    expect(Object.keys(spec.paths).length).toBeGreaterThan(15);
    expect(spec.paths["/api/cv/classify-connector"]).toBeDefined();
    expect(spec.paths["/api/vehicles/makes"]).toBeDefined();
    expect(spec.components.schemas.Vehicle).toBeDefined();
  });

  test("/api/charging-stations returns a station list", async ({ request }) => {
    const response = await request.get(
      "/api/charging-stations?minPowerKw=100&limit=10"
    );
    expect(response.ok()).toBeTruthy();
    const feed = await response.json();
    expect(Array.isArray(feed.stations)).toBe(true);
    expect(feed.stations.length).toBeGreaterThan(0);
    expect(feed.stations[0]).toHaveProperty("max_power_kw");
  });
});

test.describe("Per-vehicle pages", () => {
  test("vehicle detail page renders breadcrumb and headline economics", async ({
    page,
  }) => {
    await page.goto("/vehicles/tesla-model-3-rwd");

    await expect(
      page.getByRole("heading", { name: /Tesla Model 3/ })
    ).toBeVisible();
    await expect(page.getByText("Headline economics")).toBeVisible();
    await expect(page.getByText("Engineering")).toBeVisible();
    await expect(page.getByText(/Equivalent .* vehicles/)).toBeVisible();
    await expect(
      page.getByRole("link", { name: /Simulate in Comparison Lab/i })
    ).toBeVisible();
  });

  test("vehicles index filters makes", async ({ page }) => {
    await page.goto("/vehicles");
    await expect(
      page.getByRole("heading", { name: "UK vehicle catalog" })
    ).toBeVisible();
    await expect(page.getByRole("heading", { name: "Tesla" })).toBeVisible();
    await expect(page.getByRole("heading", { name: "BYD" })).toBeVisible();
  });
});
