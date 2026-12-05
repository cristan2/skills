// Builds viewer.html and notes.md (the run report) from what is on disk.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
                                              
                                               
                                           
import { countWords, readJson, readJsonl, skillRoot, writeText } from "./util.mjs";

function loadSummaries(dir        )                      {
  const out                      = {};
  const d = join(dir, "summaries");
  if (!existsSync(d)) return out;
  for (const f of readdirSync(d)) if (f.endsWith(".json")) out[f.replace(".json", "")] = readJson(join(d, f));
  return out;
}

export function buildViewer(dir        )         {
  const book = readJson(join(dir, "book.json"));
  const plan = readJson(join(dir, "plan.json"));
  const data = JSON.stringify({ book, plan, summaries: loadSummaries(dir) }).split("<").join("\\u003c").split(String.fromCharCode(0x2028)).join(" ").split(String.fromCharCode(0x2029)).join(" ");
  const tpl = readFileSync(join(skillRoot(), "assets", "viewer.html"), "utf8");
  const out = tpl.replace("/*DATA*/", () => data);
  writeText(join(dir, "viewer.html"), out);
  return join(dir, "viewer.html");
}

function loadRecords(dir        )               {
  const d = join(dir, "work", "steps");
  if (!existsSync(d)) return [];
  return readdirSync(d).filter((f) => f.endsWith(".json")).map((f) => readJson(join(d, f))              );
}

const pct = (a        , b        ) => (b ? ((100 * a) / b).toFixed(1) + "%" : "–");
const avg = (a        , n        ) => (n ? (a / n).toFixed(1) : "–");

export function buildNotes(dir        )         {
  const book = readJson(join(dir, "book.json"));
  const plan = readJson(join(dir, "plan.json"))        ;
  const recs = loadRecords(dir);
  const log = readJsonl(join(dir, "log.jsonl"));
  const sums = loadSummaries(dir);

  const live = plan.chapters.filter((c             ) => !c.skippable && c.passages.length);
  const doneChapters = live.filter((c) => sums[c.id]?.status === "done");
  let originalWords = 0;
  for (const c of doneChapters) {
    const bc = book.chapters.find((x     ) => x.id === c.id);
    originalWords += bc.blocks.reduce((a        , b     ) => a + countWords(b.text), 0);
  }

  const lines           = [];
  lines.push(`# ZoomRead notes — ${book.title}`, "");
  lines.push(`Model: ${plan.model || "(not recorded: set \"model\" in plan.json)"} · length preference: essence ${plan.lengthPreference.essence}, digest ${plan.lengthPreference.digest}, abridged ${plan.lengthPreference.abridged} · original fits: digest ${plan.originalFit.digestMaxWords ?? "always"}, essence ${plan.originalFit.essenceMaxWords ?? "always"} · carried-context budget ${plan.carriedContextBudget} tokens`, "");
  lines.push(`Chapters summarized: ${doneChapters.length} of ${live.length} (${plan.chapters.length - live.length} skippable). Original words in the summarized chapters: ${originalWords}.`, "");

  lines.push("## Size per level", "", "| Level | Summaries | Items or sentences | Words | Avg words per item | Avg sentences per summary | Share of the Original |", "|---|---|---|---|---|---|---|");
  for (const lv of ["essence", "digest", "abridged"]         ) {
    const rs = recs.filter((r) => r.level === lv && sums[r.chapterId]?.status === "done");
    const items = rs.reduce((a, r) => a + r.items.length, 0);
    const words = rs.reduce((a, r) => a + r.counts.words, 0);
    const sents = rs.reduce((a, r) => a + r.counts.sentences, 0);
    lines.push(`| ${lv} | ${rs.length} | ${items} | ${words} | ${avg(words, items)} | ${avg(sents, rs.length)} | ${pct(words, originalWords)} |`);
  }
  lines.push("");

  const count = (type        , pred                      ) => log.filter((e) => e.type === type && (!pred || pred(e))).length;
  const ctx = recs.filter((r) => r.carriedContextTokens > 0);
  lines.push("## Checks and quality signals", "");
  lines.push(`- Checks failed on the first try (one redo each): ${count("check", (e) => /one redo/.test(e.message))}`);
  lines.push(`- Redos: ${count("regeneration")}`);
  lines.push(`- Still failing after the redo ("check failed"): ${count("check", (e) => e.details?.status === "check failed")}`);
  lines.push(`- "Longer by choice": ${count("longer-by-choice")}`);
  lines.push(`- Trace fallbacks: ${count("trace-fallback")}`);
  lines.push(`- Coverage notes (source items no sentence draws on): ${count("coverage")}`);
  lines.push(`- Dropped content blocks (content rules): ${count("dropped-content")}`);
  lines.push(`- Carried context: average ${avg(ctx.reduce((a, r) => a + r.carriedContextTokens, 0), ctx.length)} tokens of a ${plan.carriedContextBudget} budget`);
  lines.push(`- Steps that read the Original: ${recs.filter((r) => r.originalIncluded).length} of ${recs.length}`, "");

  const first           = [];
  for (const c of doneChapters) {
    const e = sums[c.id].essence?.[0];
    if (e) first.push(`${c.title}: ${e.text}`);
  }
  if (first.length) {
    lines.push("## The book's argument: first sentence of each Essence", "");
    first.forEach((f) => lines.push(`- ${f}`));
    lines.push("");
  }

  writeText(join(dir, "report.md"), lines.join("\n"));
  const notes = join(dir, "notes.md");
  if (!existsSync(notes)) {
    const intro = [`# Reading notes — ${book.title}`, "", "The numbers are in report.md (rebuilt on every run). This file is yours and is never overwritten.", ""];
    writeText(notes, intro.concat(checklist).join("\n"));
  }
  return join(dir, "report.md");
}

const checklist           = (
  [
    "## Checklist (fill in while reading viewer.html)",
    "",
    "- [ ] Did you read mostly through Essence and Digest, going down a level only when needed?",
    "- [ ] Spot-check about 10 traces: does each sentence really come from what it points to?",
    "- [ ] Are the levels clearly different (Digest isn't just a shorter Abridged; Essence opens with the main point)?",
    "- [ ] Per level, was it too long, right, or too short? Essence: ___ Digest: ___ Abridged: ___",
    "- [ ] Any factual errors you noticed?",
    "- [ ] Did the carried context seem enough (no repeated or contradictory framing between passages)?",
    "- [ ] How much time did reading at the compact levels take compared with reading the Original?",
    "",
  ]
);
