/** Frame-exact recording: the page clock only moves when a frame is taken, so a busy machine cannot cause stutter. */
import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { chromium } from "playwright";

export const FPS = 30;
export const APP = process.env.APP ?? "http://127.0.0.1:5196/";

export async function openStage() {
  const browser = await chromium.launch({ headless: true, channel: "chromium", args: ["--lang=en-US", "--mute-audio", "--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1.5, locale: "en-US", timezoneId: "America/New_York", acceptDownloads: true });
  return { browser, context };
}

export class Shot {
  constructor(page, name) {
    mkdirSync("out", { recursive: true });
    this.page = page;
    this.file = `out/${name}.mp4`;
    this.frames = 0;
    this.ff = spawn("ffmpeg", ["-y", "-loglevel", "error", "-f", "image2pipe", "-c:v", "mjpeg", "-r", `${FPS}`, "-i", "-", "-c:v", "libx264", "-preset", "medium", "-crf", "15", "-pix_fmt", "yuv420p", "-r", `${FPS}`, this.file], { stdio: ["pipe", "inherit", "inherit"] });
    this.closed = new Promise((ok, no) => this.ff.on("close", (c) => (c ? no(new Error(`ffmpeg ${c}`)) : ok())));
    this.cursor = { x: 640, y: 420 };
  }

  static async freeze(page) {
    await page.clock.pauseAt(new Date(await page.evaluate(() => Date.now()) + 50));
    await page.evaluate(() => {
      const c = document.createElement("div");
      c.id = "film-cursor";
      c.innerHTML = '<svg width="26" height="30" viewBox="0 0 26 30"><path d="M3 2v21l5.6-5 3.7 8.6 4.3-1.9-3.7-8.4 7.6-.5Z" fill="#fff" stroke="#13211f" stroke-width="1.8"/></svg>';
      c.style.cssText = "position:fixed;left:0;top:0;z-index:99999;pointer-events:none;display:none";
      document.body.append(c);
    });
  }

  /** Records for `seconds`; `each(t)` runs before every frame with t from 0 to 1. */
  async roll(seconds, each) {
    const n = Math.round(seconds * FPS);
    for (let i = 0; i < n; i++) {
      await each?.(n > 1 ? i / (n - 1) : 1);
      await this.page.clock.runFor(1000 / FPS);
      const image = await this.page.screenshot({ type: "jpeg", quality: 94 });
      if (!this.ff.stdin.write(image)) await new Promise((r) => this.ff.stdin.once("drain", r));
      this.frames++;
    }
  }

  /** Lets work outside the page clock finish (workers, network) without recording. */
  async settle(test, ms = 60000) {
    const until = Date.now() + ms;
    while (!(await this.page.evaluate(test))) {
      if (Date.now() > until) throw new Error(`not ready: ${test}`);
      await this.page.clock.runFor(16);
      await new Promise((r) => setTimeout(r, 30));
    }
  }

  async point(locator, seconds = 0.7) {
    await locator.scrollIntoViewIfNeeded();
    const b = await locator.boundingBox();
    const from = { ...this.cursor };
    const to = { x: b.x + Math.min(b.width * 0.5, 160), y: b.y + b.height * 0.55 };
    await this.roll(seconds, async (t) => {
      const e = 1 - (1 - t) ** 3;
      this.cursor = { x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e };
      await this.page.evaluate(({ x, y }) => {
        const c = document.getElementById("film-cursor");
        c.style.display = "block";
        c.style.transform = `translate(${x}px,${y}px)`;
      }, this.cursor);
    });
  }

  async click(locator, seconds = 0.7) {
    await this.point(locator, seconds);
    await locator.click();
    await this.roll(0.25);
  }

  async type(locator, text, seconds) {
    await this.click(locator, 0.5);
    let done = 0;
    await this.roll(seconds, async (t) => {
      const upto = Math.round(text.length * t);
      if (upto > done) await locator.pressSequentially(text.slice(done, upto));
      done = upto;
    });
  }

  async end() {
    this.ff.stdin.end();
    await this.closed;
    console.log(this.file, (this.frames / FPS).toFixed(2), "s");
    return this.frames / FPS;
  }
}
