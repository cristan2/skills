# ZoomRead skill

Fast-read a non-fiction EPUB by reading each part of it at one of four compaction levels, and click down to more detail only where you need it:

| Level | What it is |
|---|---|
| **Essence** | One paragraph per chapter. The first sentence is the chapter's main point. |
| **Digest** | One short paragraph per passage (a section, or a part of a long section). |
| **Abridged** | The original cut down item by item: about one sentence per paragraph. |
| **Original** | The book's own text, exactly as extracted. Code extracts it; the model never rewrites it. |

Every summary sentence has a **trace** back to what it came from, and a standalone four-panel viewer (`viewer.html`) lets you click through them.

Scripts do everything deterministic (extraction, structure, prompt building, checks). Claude, and subagents it starts, only write the summaries from prompt files the scripts prepare. The original requirements are in `docs/history/`; the rework that simplified the skill is recorded in `docs/REWORK.md`.

## Requirements

- Node.js 20 or later. No `npm install`: the skill has no dependencies.
- Claude Code, to run the skill.
- Building from source (only if you change `src/`) needs Node 22.13 or later.

## Installing

The skill is the `zoomread` folder. Make Claude Code see it by copying or linking it into one of:

- `~/.claude/skills/zoomread` (all projects), or
- `<your project>/.claude/skills/zoomread` (one project).

## Using it

In Claude Code, ask for it in plain words, for example: "Run ZoomRead on `C:\books\my-book.epub`". Claude follows [SKILL.md](SKILL.md). The steps, and where you are involved:

1. **Extract.** Reads the EPUB into `book.json` and tells you the title, chapter count, word count and any problems.
2. **Structure.** Decides chapters, passages (sections, split at topic shifts when a section is over ~2,500 words, combined when under ~300), paragraph groups and skippable chapters (contents, copyright, notes, index and so on). Long sections with no subheadings need one model call each to find topic shifts first.
3. **Plan review: the one stop.** Claude shows the outline, the skippable chapters, the warnings and a rough token cost, and offers either the whole book or a pilot chapter first. Nothing is generated before your OK. A warning marked blocking (for example "too much of the book needed model-based splitting") needs you to accept it explicitly. You may edit `plan.json` first (see [The plan](#the-plan)).
4. **Full run.** If you chose the pilot, Claude stops after the first chapter so you can open `viewer.html`, fill in `notes.md`, and say whether to adjust `prompts/overrides.md` or the guidance. Otherwise it runs to the end without asking again: one subagent per chapter, strictly one after another in reading order, so each chapter sees summaries of what came before. After the last chapter, one more step writes the book overview from all the Essences; the viewer shows it as "Book" at the top of the chapter list.
5. **Result.** `viewer.html` to read, `report.md` for the numbers, `notes.md` for your judgement.

Runs are **resumable**. If you stop, ask Claude to continue; it looks at `status` and picks up at the first unfinished step.

### Reading the viewer

Open `viewer.html` by double-click (no server needed). Click a sentence to open the next panel to the right, scrolled to its source. Click a panel's title to collapse it. "Scroll together by passage" lines the panels up. Skippable chapters appear in the Original only. "Book", at the top of the chapter list, shows the book overview in the Essence panel. Each panel shows its size as the app does: the book's words and share of the Original under the title, and the open chapter's in a bar below ("7,000 words / 33%"). 100% is the text the plan summarizes (the passages, less paragraphs kept as they are), and the book figure counts only finished chapters. The last chapter you opened is remembered in the browser.

## Using the command line directly

`zr` below is `node <skill folder>/scripts/zoomread.mjs`. Every command prints JSON except `outline`.

| Command | What it does |
|---|---|
| `zr extract <book.epub> [--out <dir>]` | Writes `book.json` (default folder `./library/books/<id>`). |
| `zr structure <dir> [--guidance "..."] [--model "..."]` | Writes `plan.json`. May report `needs-topic-shifts`: answer each request's prompt file, then run it again with the same flags. `--redo` rebuilds an existing plan. |
| `zr outline <dir>` | Prints chapters, passages, skippable chapters and warnings for review. |
| `zr approve <dir> [--accept-warnings]` | Marks the plan reviewed. Generation refuses to start before this. |
| `zr next <dir> [--chapter cNN]` | Prepares the next chapter's step (one per chapter) and prints where its prompt and answer files go. |
| `zr accept <dir> <stepId>` | Checks the chapter's answer file. Returns `accepted`, `redo` with the failed parts (one redo per chapter), or `error` if the answer is not valid JSON (fix it and accept again). |
| `zr status <dir>` | Progress per chapter. |
| `zr report <dir>` | Rebuilds `viewer.html` and `report.md`; creates `notes.md` once. |

The generation loop for one chapter is: `next` → read the prompt file → write the JSON answer to the answer file → `accept` → repeat until `next` says `chapter-done`. Chapters must run in reading order.

## The plan

`plan.json` in the book folder holds the structure and a few fields you can edit at the plan review, before you say go:

| Key | Effect |
|---|---|
| `guidance` | A note added to every prompt (for example "focus on practical advice"). It changes emphasis, never facts. |
| `model` | Free text recorded in the report. |
| `chapters[].skippable` | Set `true` to skip a chapter. Setting it back needs `structure --redo`. |

Everything else is fixed in code (`src/settings.ts`) as the ZoomRead app's defaults: lists and quotes are paraphrased, tables kept, figures kept as their caption, footnotes and epigraphs dropped; passages split above ~2,500 words and combined below ~300; Digest and Essence always read the whole Original they cover.

## The rules the model follows

Every summary prompt gets three rule layers, in this order:

1. `prompts/rules.md`: the summarization rules, lengths included, exported from the ZoomRead app. Never edit it by hand: change the app's prompts, then run `npm run export-skill-rules -- C:\Proiecte\skills\zoomread` in the app's repository. A prompt gets the shared sections plus its own level's section.
2. `prompts/overrides.md`: your own changes, which take precedence over the rules (for example a different length for a hosted model). Optional; the export never touches it.
3. The book's `guidance` from `plan.json`. It changes emphasis, never facts, and the report records it.

`prompts/levels/chapter.md` and `overview.md` hold only the task mechanics: what the model is given, the ids, and the answer format. Editing a prompt only affects chapters generated afterwards.

## Files in the skill

| Path | What it is |
|---|---|
| [SKILL.md](SKILL.md) | The instructions Claude follows: the flow, the subagent brief, the "never" rules. |
| [prompts/rules.md](prompts/rules.md) | The summarization rules, generated by the app's export. Never edited by hand. |
| `prompts/overrides.md` | Optional: your changes to the rules, which take precedence. |
| [prompts/levels/](prompts/levels) | `chapter.md`, the task for one chapter step (inputs, ids, answer format), `overview.md` for the book overview, and `topic-shifts.md`. |
| [reference/formats.md](reference/formats.md) | Book folder layout and ID conventions, and how they differ from the app. |
| [assets/viewer.html](assets/viewer.html) | The four-panel reader template that `report` fills with the book's data. |
| [scripts/zoomread.mjs](scripts/zoomread.mjs) and `scripts/lib/*.mjs` | The runnable, dependency-free JavaScript. This is what the skill runs. |
| [src/](src) | The TypeScript source, one file per job (see below). |
| [build.mjs](build.mjs) | Turns `src/*.ts` into `scripts/`. |

Source files in `src/`:

- `zip.ts`, `html.ts`, `epub.ts`, `extract.ts`: read the EPUB into blocks with stable IDs.
- `structure.ts`, `items.ts`: chapters, passages, paragraph groups and Abridged items.
- `prompts.ts`, `promptfiles.ts`, `records.ts`: build each chapter's prompt, including the carried context, and the per-part records.
- `steps.ts`, `checks.ts`: the next/accept loop, one step per chapter, the checks and the one redo.
- `report.ts`, `cli.ts`, `settings.ts`, `util.ts`: the viewer and report, the commands, the fixed rules and defaults, and helpers.

## What a book folder contains

Generated data lives outside the skill (default `./library/books/<id>`), and holds the book's text, so keep it out of anything you share.

| File | Contents |
|---|---|
| `source.epub`, `book.json` | The input and the extracted Original (chapters, blocks with IDs). |
| `plan.json` | Guidance, model, structure and warnings. Edit it at the plan review, before you say go. |
| `summaries/cNN.json` | One file per chapter: Essence, and Digest and Abridged per passage, each item with its trace. |
| `summaries/overview.json` | The book overview: a few paragraphs about the whole book, written after the last chapter. |
| `log.jsonl` | One event per line: structure decisions, checks, redos, inputs read, carried-context IDs, counts, trace fallbacks. |
| `viewer.html`, `report.md`, `notes.md` | The reader, the numbers per level and check statistics, and your checklist (never overwritten). |
| `work/` | Chapter prompts and answers, the accepted records (Abridged and Digest per passage, Essence per chapter) and pending steps. |

## Checks and retries

Right after each chapter's answer the scripts check the whole answer: missing or extra Abridged items, a summary longer than its own source (a Digest longer than its passage's Abridged, an Essence longer than the Digests), and numbers written in digits that don't appear in the Original. If any part fails, there is one redo that asks only for the failed parts, with the reasons. Then each part keeps the better of its two versions, and a part still failing is logged as "check failed". A part still missing becomes "(not summarized: see the Original)". Invalid trace labels fall back to the whole passage or chapter and are logged, with no redo. Extra Abridged ids are ignored and logged.

## Developing

Edit `src/*.ts`, then run `node build.mjs` to regenerate `scripts/`. Keep to erasable TypeScript (no enums or parameter properties), since the build only strips types. There is no automated test suite yet. Testing is by manual runs on the public-domain EPUBs in the ZoomRead app's `fixtures/epub/` (Russell, Mill). The first build ran a pilot chapter for real; the reworked skill has so far been checked only with a mechanical stand-in answerer, which exercises `accept`, the redo and the fallbacks without a model.
