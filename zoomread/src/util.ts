// Small helpers shared by every module. Only erasable TypeScript syntax is used (no enums,
// namespaces or parameter properties), so build.mjs can turn each file into plain JavaScript by
// stripping types.
import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export function sha256(data: Uint8Array | string): string {
  return createHash("sha256").update(data).digest("hex");
}

export function readJson(path: string): any {
  return JSON.parse(readFileSync(path, "utf8"));
}

export function writeJson(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", "utf8");
}

export function writeText(path: string, text: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text, "utf8");
}

export function appendJsonl(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  appendFileSync(path, JSON.stringify(value) + "\n", "utf8");
}

export function readJsonl(path: string): any[] {
  if (!existsSync(path)) return [];
  return readFileSync(path, "utf8")
    .split("\n")
    .filter((l) => l.trim())
    .map((l) => JSON.parse(l));
}

/** The skill's root folder: the nearest parent of this module that holds `prompts/targets.json`. */
export function skillRoot(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(dir, "prompts", "targets.json"))) return dir;
    dir = resolve(dir, "..");
  }
  throw new Error("Cannot find the skill's prompts/ folder.");
}

export function pad(n: number, width: number): string {
  return String(n).padStart(width, "0");
}

/** Counts words: runs of letters/digits, keeping inner apostrophes and hyphens. */
export function countWords(text: string): number {
  const m = text.match(/[\p{L}\p{N}][\p{L}\p{N}'’\-]*/gu);
  return m ? m.length : 0;
}

/** Token estimate used for budgets: words × 1.4 + 15 % (the app's default). */
export function estimateTokens(words: number): number {
  return Math.ceil(words * 1.4 * 1.15);
}

const ABBREVIATION =
  /(?:^|[\s(])(?:Mr|Mrs|Ms|Dr|Prof|St|Sr|Jr|vs|etc|cf|Fig|Figs|No|Nos|Vol|Ch|pp|p|ca|Inc|Ltd|Co|Mt|Gen|Col|Capt|Rev|Hon|viz|e\.g|i\.e|a\.m|p\.m)\.$/i;

/** Splits text into sentences. Good enough for checks; not a linguistic tool. */
export function splitSentences(text: string): string[] {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return [];
  const raw = clean.split(
    /(?<=[.!?…]["'”’)\]]*)\s+(?=["“‘'(\[]*[\p{Lu}\p{N}])/u,
  );
  const out: string[] = [];
  for (const part of raw) {
    const prev = out[out.length - 1];
    if (
      prev !== undefined &&
      (ABBREVIATION.test(prev) || /(?:^|\s)\p{Lu}\.$/u.test(prev))
    ) {
      out[out.length - 1] = prev + " " + part;
    } else {
      out.push(part);
    }
  }
  return out;
}

export function slugify(text: string): string {
  const s = text
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return s.slice(0, 60).replace(/-+$/, "") || "book";
}

export function chapterIdOf(n: number): string {
  return "c" + pad(n, 2);
}

export function blockId(chapterId: string, n: number): string {
  return `${chapterId}-p${pad(n, 4)}`;
}

/** `c07-p0042` → number 42. */
export function blockNumber(id: string): number {
  const m = /-p(\d+)$/.exec(id);
  if (!m) throw new Error("Not a block id: " + id);
  return Number(m[1]);
}

export function chapterOfId(id: string): string {
  return id.split("-")[0] as string;
}

/** `c07-p0012..p0031` or `c07-p0012` → bounds, or undefined. */
export function parseRange(
  range: string,
): { chapter: string; from: number; to: number } | undefined {
  const m = /^(c\d{2,})-p(\d{4,})(?:\.\.p(\d{4,}))?$/.exec(range);
  if (!m) return undefined;
  const from = Number(m[2]);
  return { chapter: m[1] as string, from, to: m[3] ? Number(m[3]) : from };
}

export function rangeString(chapter: string, from: number, to: number): string {
  return from === to
    ? blockId(chapter, from)
    : `${blockId(chapter, from)}..p${pad(to, 4)}`;
}

export function nowIso(): string {
  return new Date().toISOString();
}

/** The language's English name for prompts ("en-GB" → "English"). */
export function languageName(tag: string): string {
  try {
    const base = tag.split("-")[0] as string;
    return new Intl.DisplayNames(["en"], { type: "language" }).of(base) ?? tag;
  } catch {
    return tag;
  }
}
