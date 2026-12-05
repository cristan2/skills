#!/usr/bin/env node
// Command line entry. Every command prints JSON (or plain text for `outline`) so an agent can read it.
import { copyFileSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { extractBook } from "./lib/extract.mjs";
                                             
import { abridgedItems } from "./lib/items.mjs";
import { buildNotes, buildViewer } from "./lib/report.mjs";
import { accept, assembleChapter, load, next } from "./lib/steps.mjs";
import { runStructure } from "./lib/structure.mjs";
                                           
import { defaultSettings } from "./lib/settings.mjs";
import { countWords, readJson, writeJson, writeText } from "./lib/util.mjs";

const HELP = `zoomread: read a book at four compaction levels (Essence, Digest, Abridged, Original)

  extract <book.epub> [--out <dir>]      Extract the Original into book.json (default dir: ./library/books/<id>)
  structure <dir> [--redo] [--guidance "..."] [--model "..."]
                                         Decide chapters, passages and groups; writes plan.json.
                                         May ask for topic-shift answers first; run it again afterwards.
  outline <dir>                          Print the plan for review
  approve <dir> [--accept-warnings]      Freeze the plan review: generation may start
  next <dir> [--chapter cNN]             Prepare the next chapter step and print where its prompt and answer go
  accept <dir> <stepId>                  Check the chapter answer: accept it or ask for one redo
  status <dir>                           Progress per chapter
  report <dir>                           Rebuild viewer.html and report.md (creates notes.md once)
`;

function parseArgs(argv          )                                                          {
  const pos           = [];
  const flags                                = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]          ;
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const nextArg = argv[i + 1];
      if (nextArg !== undefined && !nextArg.startsWith("--") && ["out", "chapter", "guidance", "model"].includes(key)) {
        flags[key] = nextArg;
        i++;
      } else flags[key] = true;
    } else pos.push(a);
  }
  return { pos, flags };
}

function out(value         )       {
  console.log(typeof value === "string" ? value : JSON.stringify(value, null, 2));
}

function fail(message        )        {
  console.error(message);
  process.exit(1);
}

function main(argv          )       {
  const { pos, flags } = parseArgs(argv);
  const cmd = pos[0];
  if (!cmd || cmd === "help" || flags["help"]) return out(HELP);

  if (cmd === "extract") {
    const epub = pos[1];
    if (!epub) fail("Usage: extract <book.epub> [--out <dir>]");
    const file = resolve(epub          );
    if (!existsSync(file)) fail("File not found: " + file);
    const book = extractBook(file);
    const dir = resolve(typeof flags["out"] === "string" ? flags["out"] : join("library", "books", book.id));
    mkdirSync(dir, { recursive: true });
    writeJson(join(dir, "book.json"), book);
    copyFileSync(file, join(dir, "source.epub"));
    const words = book.chapters.reduce((a, c) => a + c.blocks.reduce((b, x) => b + countWords(x.text), 0), 0);
    return out({
      dir,
      id: book.id,
      title: book.title,
      author: book.author ?? null,
      language: book.language,
      tocSource: book.tocSource,
      chapters: book.chapters.length,
      words,
      issues: book.issues,
      next: `structure ${dir}`,
    });
  }

  const dir = pos[1] ? resolve(pos[1]) : "";
  if (!dir || !existsSync(join(dir, "book.json"))) fail(`Not a book folder (no book.json): ${dir || "(missing)"}`);
  const book = readJson(join(dir, "book.json"))            ;

  if (cmd === "structure") {
    if (existsSync(join(dir, "plan.json")) && !flags["redo"]) {
      fail("plan.json already exists (it may hold your edits). Use --redo to build it again from scratch; that discards generated summaries' meaning.");
    }
    const settings = defaultSettings(book.language);
    if (typeof flags["guidance"] === "string") settings.guidance = flags["guidance"];
    if (typeof flags["model"] === "string") settings.model = flags["model"];
    const res = runStructure(dir, book, settings);
    if (res.status === "needs-topic-shifts") {
      const manifest = join(dir, "work", "topics", "requests.json");
      writeJson(manifest, res.requests);
      return out({
        status: "needs-topic-shifts",
        count: res.requests.length,
        manifest,
        instruction: "Each request has a promptFile and an answerFile. Answer every one (they are independent, so they may be answered in parallel), then run structure again.",
        example: res.requests[0],
      });
    }
    return out({
      status: "plan-written",
      planFile: join(dir, "plan.json"),
      summary: res.summary,
      warnings: res.plan.warnings,
      next: res.plan.warnings.some((w) => w.blocking)
        ? `The one stop: outline ${dir} and show it with the warnings and a rough cost. There are blocking warnings: approve only if the user explicitly accepts them (--accept-warnings).`
        : `The one stop: outline ${dir} and show it with the warnings and a rough cost, then approve ${dir} on the user's go (whole book, or a pilot chapter first).`,
    });
  }

  if (!existsSync(join(dir, "plan.json"))) fail("No plan.json yet. Run `structure` first.");

  if (cmd === "outline") {
    const l = load(dir);
    const lines           = [`${book.title} (${book.language}) — plan ${l.plan.approvedAt ? "approved " + l.plan.approvedAt : "NOT approved yet"}`, ""];
    for (const c of l.plan.chapters) {
      const bc = book.chapters.find((x) => x.id === c.id) ;
      const w = bc.blocks.reduce((a, b) => a + countWords(b.text), 0);
      lines.push(`${c.id}  ${c.title}${c.part ? ` [${c.part}]` : ""}  (${w} words)${c.skippable ? `  SKIPPABLE: ${c.skippableReason}` : ""}`);
      for (const p of c.passages) {
        const items = abridgedItems(bc, p);
        lines.push(`    ${p.id}  ${p.range}${p.sectionTitle ? `  "${p.sectionTitle}"` : ""}${p.groups.length ? `  groups: ${p.groups.length}` : ""}${p.topicLabel ? `  topic: ${p.topicLabel}` : ""}  → ${items.items.length} Abridged item(s)`);
      }
    }
    if (l.plan.warnings.length) {
      lines.push("", "Warnings:");
      for (const w of l.plan.warnings) lines.push(`  ${w.blocking ? "[BLOCKING]" : "[note]"} ${w.code}: ${w.message}`);
    }
    return out(lines.join("\n"));
  }

  if (cmd === "approve") {
    const plan = readJson(join(dir, "plan.json"))        ;
    const blocking = plan.warnings.filter((w) => w.blocking);
    if (blocking.length && !flags["accept-warnings"]) {
      return out({ status: "blocked", message: "The plan has blocking warnings. Ask the user; if they agree, run again with --accept-warnings.", warnings: blocking });
    }
    plan.approvedAt = new Date().toISOString();
    writeJson(join(dir, "plan.json"), plan);
    return out({ status: "approved", approvedAt: plan.approvedAt });
  }

  if (cmd === "next") return out(next(dir, typeof flags["chapter"] === "string" ? flags["chapter"] : undefined));

  if (cmd === "accept") {
    const stepId = pos[2];
    if (!stepId) fail("Usage: accept <dir> <stepId>");
    return out(accept(dir, stepId          ));
  }

  if (cmd === "status") {
    const l = load(dir);
    const rows = l.plan.chapters.map((c) => {
      if (c.skippable) return { chapter: c.id, title: c.title, state: "skippable" };
      const s = existsSync(join(dir, "summaries", `${c.id}.json`)) ? (readJson(join(dir, "summaries", `${c.id}.json`))                      ).status : "not-started";
      return { chapter: c.id, title: c.title, state: s };
    });
    return out({ approved: !!l.plan.approvedAt, chapters: rows });
  }

  if (cmd === "report") {
    const l = load(dir);
    for (let i = 0; i < l.plan.chapters.length; i++) if (!(l.plan.chapters[i]                          ).skippable) assembleChapter(l, i);
    const report = buildNotes(dir);
    const viewer = buildViewer(dir);
    return out({ viewer, report, notes: join(dir, "notes.md") });
  }

  void writeText;
  fail("Unknown command: " + cmd + "\n\n" + HELP);
}

main(process.argv.slice(2));
