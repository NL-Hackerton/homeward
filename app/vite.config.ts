import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import preact from "@preact/preset-vite";
import { defineConfig, type Plugin } from "vite";

/** Writes the list of files the service worker stores on install, with a version that changes with their content. */
function precache(): Plugin {
  let dir = "";
  return {
    name: "precache",
    apply: "build",
    configResolved(config) {
      dir = config.build.outDir;
    },
    closeBundle() {
      const files = readdirSync(dir, { recursive: true, withFileTypes: true })
        .filter((f) => f.isFile() && !/\.(woff|map)$|^sw\.js$|^precache\.json$/.test(f.name))
        .map((f) => relative(dir, join(f.parentPath, f.name)))
        .sort();
      const hash = createHash("sha256");
      for (const f of files) hash.update(f).update(readFileSync(join(dir, f)));
      const version = hash.digest("hex").slice(0, 12);
      const sw = join(dir, "sw.js");
      writeFileSync(sw, readFileSync(sw, "utf8").replace("__VERSION__", version).replace('"__FILES__"', JSON.stringify(["./", ...files])));
    },
  };
}

export default defineConfig({
  base: "./",
  plugins: [preact(), precache()],
  worker: { format: "es" },
  build: { target: "es2023", chunkSizeWarningLimit: 1600 },
});
