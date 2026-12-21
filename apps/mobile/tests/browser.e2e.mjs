import assert from "node:assert/strict";
import fs from "node:fs";
import { after, before, describe, it } from "node:test";
import { chromium } from "playwright-core";

const WEB_URL = process.env.E2E_WEB_URL || "http://localhost:8085";

function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return undefined;
}

describe("AquaFlow Browser E2E Tests", () => {
  let browser;
  let context;
  let page;
  const consoleErrors = [];
  const pageErrors = [];
  const serverErrors = [];

  before(async () => {
    const executablePath = findBrowserExecutable();
    browser = await chromium.launch({
      ...(executablePath ? { executablePath } : {}),
      headless: true,
    });
    context = await browser.newContext({
      viewport: { width: 430, height: 900 },
    });
    page = await context.newPage();

    page.on("console", (msg) => {
      if (msg.type() === "error") {
        const txt = msg.text();
        // Browser logs network 401 on intentional invalid-login test
        if (!txt.includes("status of 401 (Unauthorized)")) {
          consoleErrors.push(txt);
        }
      }
    });
    page.on("pageerror", (err) => {
      pageErrors.push(String(err));
    });
    page.on("response", (res) => {
      if (res.status() >= 500) {
        serverErrors.push(`${res.status()} ${res.url()}`);
      }
    });
    page.on("dialog", async (dialog) => {
      await dialog.accept();
    });

    await page.goto(WEB_URL, { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.getByText("AquaFlow SaaS").waitFor({ timeout: 90000 });
  });

  after(async () => {
    if (context) await context.close();
    if (browser) await browser.close();
    assert.deepEqual(consoleErrors, [], `Browser console errors: ${consoleErrors.join(" | ")}`);
    assert.deepEqual(pageErrors, [], `Uncaught page errors: ${pageErrors.join(" | ")}`);
    assert.deepEqual(serverErrors, [], `HTTP 5xx errors: ${serverErrors.join(" | ")}`);
  });

  async function ensureLoggedOut() {
    const loginVisible = await page.getByText("AquaFlow SaaS").isVisible().catch(() => false);
    if (!loginVisible) {
      await page.evaluate(() => localStorage.clear());
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.getByText("AquaFlow SaaS").waitFor({ timeout: 20000 });
    }
  }

  async function loginAs(phone, pin) {
    await ensureLoggedOut();
    await page.getByPlaceholder("Enter 10-digit phone").fill(phone);
    await page.getByPlaceholder("••••").fill(pin);
    await page.getByText("Sign In →").click();
  }

  async function signOut() {
    await page.getByText("Profile", { exact: true }).click();
    await page.getByText("Sign Out", { exact: true }).waitFor({ timeout: 10000 });
    await page.getByText("Sign Out", { exact: true }).click();
    await page.getByText("AquaFlow SaaS").waitFor({ timeout: 15000 });
  }

  it("1. Login screen rejects invalid PIN cleanly in browser", async () => {
    await loginAs("9523990312", "9999");
    await page.getByText(/Invalid/i).waitFor({ timeout: 15000 });
    assert.equal(await page.getByText("Sign In →").isVisible(), true);
  });

  it("2. Super Admin inspects 5 seeded water dealers, edits a driver via SaaS UI, and signs out", async () => {
    await loginAs("9523990312", "2121");
    await page.getByText("SaaS Admin (₹200/mo)").waitFor({ timeout: 20000 });

    for (const dealerName of [
      "Neer Jal Suppliers",
      "Shudh Aqua Hub",
      "Amrit Drop Agency",
      "Jaldhara Pure Water",
      "Prana Mineral Depot",
    ]) {
      const el = page.getByText(dealerName, { exact: true });
      await el.scrollIntoViewIfNeeded();
      assert.equal(await el.isVisible(), true, `Expected ${dealerName} to be visible`);
    }

    // Locate Neer Jal Suppliers card and inspect its Owner & Drivers
    const neerCard = page
      .locator("div")
      .filter({ hasText: "Neer Jal Suppliers" })
      .filter({ hasText: "👥 Owner & Drivers" })
      .last();
    await neerCard.scrollIntoViewIfNeeded();
    await neerCard.getByText("👥 Owner & Drivers").click();

    await page.getByText("Owner & Delivery Boys (3)").waitFor({ timeout: 15000 });
    await page.getByText(/Suresh Sharma/).waitFor({ timeout: 10000 });
    await page.getByText(/Amit Patil/).waitFor({ timeout: 10000 });
    await page.getByText(/Deepak Kale/).waitFor({ timeout: 10000 });

    // Edit Amit Patil's area and restore it cleanly
    const amitRow = neerCard
      .locator("div")
      .filter({ hasText: "Amit Patil" })
      .filter({ hasText: "✏️ Edit" })
      .last();
    await amitRow.getByText("✏️ Edit").click();
    await page.getByPlaceholder("All Areas").fill("Kothrud East");
    await page.getByText("✓ Save User").click();
    await page.getByText(/Kothrud East/).waitFor({ timeout: 15000 });

    // Restore original area "Kothrud"
    await amitRow.getByText("✏️ Edit").click();
    await page.getByPlaceholder("All Areas").fill("Kothrud");
    await page.getByText("✓ Save User").click();
    await page.getByText(/📍 Kothrud/).first().waitFor({ timeout: 15000 });

    await signOut();
  });

  it("3. Water Dealer manages Drivers (2), edits driver details, inspects Stops (5) and Reports", async () => {
    await loginAs("9850010001", "1111");
    await page.getByText("Neer Jal Suppliers", { exact: true }).waitFor({ timeout: 20000 });
    await page.getByText("Drivers (2)").waitFor({ timeout: 10000 });
    await page.getByText("Stops (5)").waitFor({ timeout: 10000 });

    // Switch to Drivers (2) and edit Amit Patil inline
    await page.getByText("Drivers (2)").click();
    await page.getByText("Amit Patil").first().waitFor({ timeout: 10000 });
    await page.getByText("Deepak Kale").first().waitFor({ timeout: 10000 });

    const amitCard = page
      .locator("div")
      .filter({ hasText: "Amit Patil" })
      .filter({ hasText: "9850010002" })
      .filter({ hasText: "Stops →" })
      .last();
    await amitCard.getByText("✏️ Edit").click();
    await page.getByText("Edit Driver Details").waitFor({ state: "visible", timeout: 10000 });
    await page.getByPlaceholder("All Areas").fill("Kothrud Main");
    await page.getByText("✓ Save Driver").click();
    await page.getByText("Edit Driver Details").waitFor({ state: "hidden", timeout: 15000 });
    await page.getByText(/Kothrud Main · 📞 9850010002/).waitFor({ timeout: 15000 });

    // Restore area back to "Kothrud"
    await amitCard.getByText("✏️ Edit").click();
    await page.getByText("Edit Driver Details").waitFor({ state: "visible", timeout: 10000 });
    await page.getByPlaceholder("All Areas").fill("Kothrud");
    await page.getByText("✓ Save Driver").click();
    await page.getByText("Edit Driver Details").waitFor({ state: "hidden", timeout: 15000 });
    await page.getByText(/📍 Kothrud · 📞 9850010002/).waitFor({ timeout: 15000 });

    // Switch to Stops (5) and verify all 5 customers render
    await page.getByText("Stops (5)").click();
    for (const cust of [
      "Asha Niwas",
      "Om Sai Mess",
      "Deshmukh Villa",
      "Sagar Gym",
      "Kulkarni Home",
    ]) {
      const custEl = page.getByText(cust, { exact: true });
      await custEl.scrollIntoViewIfNeeded();
      assert.equal(await custEl.isVisible(), true, `Expected customer ${cust} in Stops`);
    }

    // Filter stops by driver Deepak Kale (2 stops: Sagar Gym, Kulkarni Home)
    await page.getByText("👷 Deepak Kale", { exact: true }).first().click();
    assert.equal(await page.getByText("Sagar Gym", { exact: true }).isVisible(), true);
    assert.equal(await page.getByText("Asha Niwas", { exact: true }).count(), 0);

    // Check Reports tab
    await page.getByText("Reports", { exact: true }).click();
    await page.getByText("📊 Sales Report").waitFor({ timeout: 10000 });
    await page.getByText("⚙️ Agency Settings").waitFor({ timeout: 10000 });

    await signOut();
  });

  it("4. Delivery Partner interacts with Walk-In QR modal, delivers a stop, rolls back, and signs out", async () => {
    await loginAs("9850010002", "2222");
    await page.getByText("🚶 + Walk-In", { exact: true }).waitFor({ timeout: 20000 });

    // Walk-In Modal + Deposit + QR test (use modal container so backdrop elements aren't targeted)
    await page.getByText("🚶 + Walk-In", { exact: true }).click();
    await page.getByText("🧴 New Jar").waitFor({ timeout: 10000 });
    const walkInModal = page
      .locator("div")
      .filter({ hasText: "🚶 Walk-In / Random Sale" })
      .filter({ hasText: "💵 CASH PAID" })
      .last();
    await walkInModal.getByText("+", { exact: true }).click();
    await walkInModal.getByText("🧴 New Jar").click();
    await walkInModal.getByText("₹180").first().waitFor({ timeout: 5000 });
    await walkInModal.getByText("📲 PAY BY QR").click();
    await page.getByText("UPI: neerjal@upi").waitFor({ timeout: 5000 });
    await page.getByText("← Back").click();
    await page.getByText("✕", { exact: true }).click();

    // Mark current pending stop delivered, verify Done badge updates, then rollback cleanly
    const doneBtnBefore = await page.getByText(/^Done \(\d+\)$/).textContent();
    const beforeCount = Number((doneBtnBefore || "").match(/\d+/)?.[0] ?? 0);

    await page.getByText("✓ Delivered", { exact: true }).click();
    await page.getByText(`Done (${beforeCount + 1})`).waitFor({ timeout: 15000 });

    await page.getByText("↺", { exact: true }).click();
    await page.getByText(`Done (${beforeCount})`).waitFor({ timeout: 15000 });

    await signOut();
  });
});
