/** Takes the still pictures for the README and the project page. */
import { chromium } from "playwright";
import { APP } from "./rig.mjs";

const browser = await chromium.launch({ headless: true, channel: "chromium", args: ["--lang=en-US", "--mute-audio", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const p = await browser.newPage({ viewport: { width: 1350, height: 900 }, deviceScaleFactor: 1.5, locale: "en-US", timezoneId: "America/New_York" });
p.on("dialog", (d) => d.accept());
const button = (name) => p.getByRole("button", { name }).first();
const save = (name) => p.screenshot({ path: `../docs/images/${name}.jpg`, type: "jpeg", quality: 88 });
const top = () => p.locator("aside").evaluate((e) => (e.scrollTop = 0));
const mapped = () => p.waitForFunction(() => document.body.innerText.includes("Send teams") && !document.body.innerText.includes("Updating"), null, { timeout: 180000 });
await p.goto(APP);
await button("Hiker, Adirondacks").click();
await p.waitForFunction(() => document.querySelector("#place").value.length > 0, null, { timeout: 90000 });
await button("Map the search").click();
await mapped();
await p.waitForTimeout(9000);
await top();
await save("hero");
console.log(await p.locator("aside").innerText());
await p.locator('input[name="view"]').nth(1).evaluate((e) => e.click());
await p.waitForTimeout(2500);
await save("rings");
await p.locator('input[name="view"]').nth(0).evaluate((e) => e.click());
await p.locator(".teams button.team").nth(1).click();
await p.waitForFunction(() => document.querySelectorAll(".why li").length > 2, null, { timeout: 60000 });
await p.waitForTimeout(1500);
await save("why");
for (const message of ["Team 2 finished Marcy Brook twice, nothing found", "footprints at Indian Falls"]) {
  await p.locator("section form textarea").fill(message);
  await button("Read message").click();
  await p.locator('[aria-label="Check the message"]').waitFor();
  await button("Update the map").click();
  await p.locator('[aria-label="Check the message"]').waitFor({ state: "detached" });
  await p.waitForFunction(() => document.querySelector(".notice[role=status]")?.textContent.startsWith("Map updated"), null, { timeout: 120000 });
}
await p.waitForFunction(() => document.body.innerText.includes("saved on this device"), null, { timeout: 120000 });
await p.waitForTimeout(6000);
await save("field");
await p.setViewportSize({ width: 1500, height: 1000 });
await p.goto(new URL("cards/diagram.html", import.meta.url).href);
await p.evaluate(() => document.fonts.ready);
await save("diagram");
await browser.close();
