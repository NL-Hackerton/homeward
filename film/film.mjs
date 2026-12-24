/** Records every scene. Lengths follow the narration in audio/voice.json. Usage: node film.mjs [scene ...] */
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { APP, openStage, Shot } from "./rig.mjs";

const voice = JSON.parse(readFileSync("audio/voice.json", "utf8"));
const only = process.argv.slice(2);
const wanted = (id) => !only.length || only.includes(id);
const lengths = existsSync("out/lengths.json") ? JSON.parse(readFileSync("out/lengths.json", "utf8")) : {};
const { browser, context } = await openStage();
const button = (p, name) => p.getByRole("button", { name, exact: false }).first();
const ready = () => document.body.innerText.includes("Send teams") && !document.body.innerText.includes("Updating the map");

async function app() {
  const p = await context.newPage();
  p.on("dialog", (d) => d.accept());
  await p.clock.install({ time: new Date("2026-12-24T15:30:00Z") }); // half past ten in the Adirondacks
  await p.clock.resume(); // the clock is shared by the context and may still be paused
  await p.goto(APP);
  await p.locator(".chip").first().waitFor();
  return p;
}
/** Fills the scene up to its narration plus a short pause. */
async function until(s, id, pad = 0.9, each) {
  const left = (voice[id] ?? 0) + pad - s.frames / 30;
  if (left > 0) await s.roll(left, each);
  lengths[id] = await s.end();
}
async function card(id, pad) {
  if (!wanted(id)) return;
  const p = await context.newPage();
  await p.goto(pathToFileURL(`cards/${id}.html`).href);
  await p.evaluate(() => document.fonts.ready);
  await p.clock.install();
  await p.clock.pauseAt(new Date(Date.now() + 1000));
  const s = new Shot(p, id);
  await until(s, id, pad, (t) => p.evaluate((t) => window.at(t), t));
  await p.close();
}
/** A slow turn of the camera, made with the right mouse button as a user would. */
function orbit(p, pixels) {
  let x = 860;
  let down = false;
  return async () => {
    if (!down) {
      await p.mouse.move(x, 330);
      await p.mouse.down({ button: "right" });
      down = true;
    }
    x += pixels / 30;
    await p.mouse.move(x, 330);
  };
}

if (["hook", "report", "walk", "why", "field", "offline"].some(wanted)) {
  const p = await app();
  await p.addStyleTag({ content: "main{grid-template-columns:486px minmax(0,1fr)!important} aside{zoom:1.24}" }); // larger text for small players
  let s = new Shot(p, "report");
  await s.settle(() => ![...document.querySelectorAll("button")].some((b) => b.textContent.startsWith("Loading")));
  await Shot.freeze(p);
  const text = "Caller reports her brother overdue. Male, 34, experienced hiker, left Marcy Dam alone around 1pm yesterday heading south toward Avalanche Lake. Grey rain jacket, small blue daypack, no headlamp. Phone goes straight to voicemail.";
  await s.roll(0.8);
  await s.click(p.getByLabel("Missing-person report"), 0.6);
  await p.getByLabel("Missing-person report").fill(text);
  await s.roll(1.2);
  await s.click(button(p, "Read report"));
  await s.settle(() => document.querySelector("#place").value.length > 0);
  await p.locator("fieldset").scrollIntoViewIfNeeded();
  await s.roll(1.6);
  await s.click(button(p, "Find"));
  await s.settle(() => document.body.innerText.includes("Marked at"));
  await s.roll(1.4);
  await until(s, "report", 0.6);

  s = new Shot(p, "walk");
  s.cursor = { x: 240, y: 560 };
  await s.click(button(p, "Map the search"), 0.5);
  await s.settle(ready);
  await until(s, "walk", 1.4);

  s = new Shot(p, "why");
  await s.click(p.locator(".teams button.team").nth(1));
  await s.settle(() => document.querySelectorAll(".why li").length > 2);
  await p.locator(".why").scrollIntoViewIfNeeded();
  await until(s, "why", 1.6);

  s = new Shot(p, "field");
  const say = async (message, seconds) => {
    const box = p.locator("section form textarea");
    await s.type(box, message, seconds);
    await s.click(button(p, "Read message"), 0.4);
    await s.settle(() => !!document.querySelector('[aria-label="Check the message"]'));
    await s.roll(1.1);
    await s.click(button(p, "Update the map"), 0.4);
    await s.settle(() => ![...document.querySelectorAll("[role=status]")].some((e) => e.textContent.includes("Updating")) && !document.querySelector('[aria-label="Check the message"]'));
  };
  await say("Team 2 finished Marcy Brook twice, nothing found", 1.4);
  await s.roll(2.0);
  await say("footprints at Indian Falls", 0.9);
  await until(s, "field", 1.8);

  s = new Shot(p, "offline");
  await s.click(button(p, "Download GPX"));
  await s.roll(0.5);
  await s.click(button(p, "Download handover"));
  await s.settle(() => document.body.innerText.includes("saved on this device"), 180000);
  await s.roll(0.8);
  await context.setOffline(true);
  await s.roll(0.5);
  const crew = p.getByLabel("Teams", { exact: true });
  await s.click(crew);
  await crew.fill("6");
  await crew.press("Enter");
  await s.settle(() => document.querySelectorAll(".teams button.team").length > 3);
  await until(s, "offline", 1.2);
  await context.setOffline(false);

  if (wanted("hook")) {
    await button(p, "Start a new search").click();
    await p.clock.resume();
    await button(p, "Hiker, Adirondacks").click();
    await p.waitForFunction(() => document.querySelector("#place").value.length > 0);
    await button(p, "Map the search").click();
    await p.waitForFunction(ready, null, { timeout: 60000 });
    await p.getByLabel("Teams", { exact: true }).fill("0");
    await p.getByLabel("Teams", { exact: true }).press("Enter");
    await p.waitForFunction(() => document.body.innerText.includes("Add a team"));
    await p.addStyleTag({ content: "main{grid-template-columns:1fr!important} aside,.timeline,#film-cursor,.maplibregl-ctrl-top-right,.pin-team{display:none!important}" });
    await p.locator('input[name="view"]').nth(1).evaluate((e) => e.click());
    await p.waitForTimeout(2500);
    await p.clock.pauseAt(new Date((await p.evaluate(() => Date.now())) + 50));
    const title = (text) => p.evaluate((t) => { let e = document.querySelector("#film-title"); if (!e) { e = document.createElement("div"); e.id = "film-title"; e.style.cssText = "position:fixed;left:56px;bottom:48px;font:600 46px 'Barlow Condensed';color:#fff;text-shadow:0 2px 12px #000,0 0 3px #000"; document.body.append(e); } e.innerHTML = t; }, text);
    await title("Today: distance rings");
    s = new Shot(p, "hook");
    const turn = orbit(p, 26);
    await s.roll(5.0, turn);
    await p.locator('input[name="view"]').nth(0).evaluate((e) => e.click());
    await p.locator(".timeline button").evaluate((e) => e.click());
    await title("<span style='color:#ffc27a'>Homeward</span>: learned from where people were really found");
    await until(s, "hook", 1.6, turn);
  }
  await p.close();
}

if (wanted("world")) {
  const places = [["Seoul", "37.6109, 127.0028"], ["Cape Town", "-33.9570, 18.4100"], ["Sacred Valley, Peru", "-13.2580, -72.2640"]];
  for (const [i, [name, at]] of places.entries()) {
    const p = await app();
    await p.locator("#place").fill(at);
    await button(p, "Find").click();
    await p.getByText("Marked at").waitFor();
    await p.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent === "Map the search" && !b.disabled), null, { timeout: 90000 }).catch(async (e) => { throw new Error(await p.locator("aside").innerText(), { cause: e }); });
    await button(p, "Map the search").click();
    await p.waitForFunction(ready, null, { timeout: 60000 });
    await p.waitForTimeout(3600);
    await p.addStyleTag({ content: "main{grid-template-columns:1fr!important} aside,.timeline,.maplibregl-ctrl-top-right,.pin{display:none!important} #where-name{position:fixed;left:56px;bottom:48px;font:600 44px 'Barlow Condensed';color:#fff;text-shadow:0 2px 12px #000}" });
    await p.evaluate((n) => { const e = document.createElement("div"); e.id = "where-name"; e.textContent = n; document.body.append(e); }, name);
    await p.waitForTimeout(700);
    await p.clock.pauseAt(new Date((await p.evaluate(() => Date.now())) + 50));
    const s = new Shot(p, `world${i}`);
    await s.roll(1.5, orbit(p, 60));
    lengths[`world${i}`] = await s.end();
    await p.close();
  }
}
if (wanted("practice")) {
  const p = await app();
  await button(p, "Practise").click();
  await button(p, "Start the first search").click();
  await p.waitForFunction(() => document.body.innerText.includes("5 left"), null, { timeout: 90000 });
  await p.waitForTimeout(3500);
  const s = new Shot(p, "practice");
  await Shot.freeze(p);
  for (const [x, y] of [[850, 300], [905, 330], [800, 345], [870, 385], [940, 280]]) {
    await p.mouse.click(x, y);
    await s.roll(0.22);
  }
  await s.click(button(p, "Show where they were found"), 0.3);
  await s.settle(() => !!document.querySelector(".compare"));
  await s.roll(2.6);
  lengths.practice = await s.end();
  await p.close();
}
await card("problem", 1.2);
await card("how", 1.2);
await card("result", 1.6);
execFileSync("ffmpeg", ["-y", "-v", "error", "-sseof", "-0.2", "-i", "out/hook.mp4", "-frames:v", "1", "-vf", "crop=1600:900:320:0,scale=1920:1080", "cards/end.jpg"]);
await card("end", 2.2);
writeFileSync("out/lengths.json", JSON.stringify(lengths, null, 1));
await browser.close();
