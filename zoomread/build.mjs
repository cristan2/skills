// Turns src/*.ts into plain JavaScript in scripts/, so the skill runs on Node 20+ with no
// dependencies and no TypeScript support. Run: node build.mjs   (needs Node 22.13+ to build)
import { readdirSync, readFileSync, writeFileSync, mkdirSync, rmSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { stripTypeScriptTypes } from "node:module";

const root = dirname(fileURLToPath(import.meta.url));
const src = join(root, "src");
const lib = join(root, "scripts", "lib");
rmSync(join(root, "scripts"), { recursive: true, force: true });
mkdirSync(lib, { recursive: true });

for (const f of readdirSync(src).filter((n) => n.endsWith(".ts"))) {
  const name = f.replace(/\.ts$/, "");
  const entry = name === "cli";
  let code = stripTypeScriptTypes(readFileSync(join(src, f), "utf8"), { mode: "strip" });
  // Imports between modules: "./x.ts" -> "./x.mjs" (and "./lib/x.mjs" from the entry point).
  code = code.replace(/from "\.\/([\w-]+)\.ts"/g, (_m, mod) => `from "${entry ? "./lib/" : "./"}${mod}.mjs"`);
  if (entry) code = "#!/usr/bin/env node\n" + code;
  writeFileSync(join(entry ? join(root, "scripts") : lib, entry ? "zoomread.mjs" : `${name}.mjs`), code);
}
console.log("Built scripts/zoomread.mjs and scripts/lib/*.mjs");
