# ZoomRead skill

Fast-read a non-fiction EPUB by reading each part of it at one of four compaction levels, and click down to more detail only where you need it:

| Level | What it is |
|---|---|
| **Essence** | One paragraph per chapter. The first sentence is the chapter's main point. |
| **Digest** | One short paragraph per passage (a section, or a part of a long section). |
| **Abridged** | The original cut down item by item: about one sentence per paragraph. |
| **Original** | The book's own text, exactly as extracted. Code extracts it; the model never rewrites it. |

Every summary sentence has a **trace** back to what it came from, and a standalone four-panel viewer (`viewer.html`) lets you click through them.

Scripts do everything deterministic (extraction, structure, prompt building, checks). Claude, and subagents it starts, only write the summaries from prompt files the scripts prepare. The requirements this is built from are in `../zoomread-skill-requirements.md`.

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

1. **Extract.** Reads the EPUB into `book.json` and shows you the title, chapter count, word count and any problems.
2. **Structure.** Decides chapters, passages (sections, split at topic shifts when a section is over ~2,500 words, combined when under ~300), paragraph groups and skippable chapters (contents, copyright, notes, index and so on). Long chapters with no subheadings need a few small model calls to find topic shifts first.
3. **Plan review. You decide here.** Claude shows the outline. Warnings marked blocking (for example "too much of the book needed model-based splitting") need your OK before anything is generated. You may edit `plan.json` first (see [Settings](#settings)).
4. **Pilot.** Only the first chapter is generated. Open `viewer.html`, fill in `notes.md`, and say whether to adjust the prompts or settings before the whole book.
5. **Full run.** One subagent per chapter, strictly one after another in reading order, so each chapter sees summaries of what came before.
6. **Result.** `viewer.html` to read, `report.md` for the numbers, `notes.md` for your judgement.

Runs are **resumable**. If you stop, ask Claude to continue; it looks at `status` and picks up at the first unfinished step.

### Reading the viewer

Open `viewer.html` by double-click (no server needed). Click a sentence to open the next panel to the right, scrolled to its source. Click a panel's title to collapse it. "Scroll together by passage" lines the panels up. Skippable chapters appear in the Original only. The last chapter you opened is remembered in the browser.

## Using the command line directly

`zr` below is `node <skill folder>/scripts/zoomread.mjs`. Every command prints JSON except `outline`.

| Command | What it does |
|---|---|
| `zr extract <book.epub> [--out <dir>]` | Writes `book.json` (default folder `./library/books/<id>`). |
| `zr structure <dir> [--guidance "..."] [--model "..."]` | Writes `plan.json`. May report `needs-topic-shifts`: answer each request's prompt file, then run it again with the same flags. `--redo` rebuilds an existing plan. |
| `zr outline <dir>` | Prints chapters, passages, skippable chapters and warnings for review. |
| `zr approve <dir> [--accept-warnings]` | Marks the plan reviewed. Generation refuses to start before this. |
| `zr next <dir> [--chapter cNN]` | Prepares the next step and prints where its prompt and answer files go. |
| `zr accept <dir> <stepId>` | Checks an answer file. Returns `accepted`, or `redo` with the problems (one redo per step). |
| `zr status <dir>` | Progress per chapter. |
| `zr report <dir>` | Rebuilds `viewer.html` and `report.md`; creates `notes.md` once. |

The generation loop for one chapter is: `next` → read the prompt file → write the JSON answer to the answer file → `accept` → repeat until `next` says `chapter-done`. Chapters must run in reading order.

## Settings

`plan.json` in the book folder holds the settings and the structure. After the plan review you can edit:

| Key | Effect |
|---|---|
| `guidance` | A note added to every prompt (for example "focus on practical advice"). It changes emphasis, never facts. |
| `lengthPreference` | `shorter`, `standard` or `longer`, per level. |
| `contentRules` | Per content type (list, table, figure, quote, footnote, epigraph): `drop`, `keep` or `paraphrase`. |
| `originalFit` | How much of the Original Digest and Essence read. `null` means always the whole Original they cover; a number is a word limit. |
| `carriedContextBudget` | Tokens of earlier summaries given as background (default 1,500). |
| `structureRules` | Size limits for passages, grouping thresholds and which warnings block. |
| `model` | Free text recorded in the report. |
| `chapters[].skippable` | Set `true` to skip a chapter. Setting it back needs `structure --redo`. |

Length targets themselves are in `prompts/targets.json`, and the instructions the model sees are in `prompts/`. Editing a prompt only affects steps generated afterwards.

## Files in the skill

| Path | What it is |
|---|---|
| [SKILL.md](SKILL.md) | The instructions Claude follows: the flow, the subagent brief, the "never" rules. |
| [prompts/rules.md](prompts/rules.md) | The plain-language faithfulness rules every summary prompt includes. |
| [prompts/levels/](prompts/levels) | One instruction file per level (`essence.md`, `digest.md`, `abridged.md`), plus `topic-shifts.md`. |
| [prompts/targets.json](prompts/targets.json) | The only place length targets are defined; the prompts and the checks both read it. |
| [reference/formats.md](reference/formats.md) | Book folder layout and ID conventions, and how they differ from the app. |
| [assets/viewer.html](assets/viewer.html) | The four-panel reader template that `report` fills with the book's data. |
| [scripts/zoomread.mjs](scripts/zoomread.mjs) and `scripts/lib/*.mjs` | The runnable, dependency-free JavaScript. This is what the skill runs. |
| [src/](src) | The TypeScript source, one file per job (see below). |
| [build.mjs](build.mjs) | Turns `src/*.ts` into `scripts/`. |

Source files in `src/`:

- `zip.ts`, `html.ts`, `epub.ts`, `extract.ts`: read the EPUB into blocks with stable IDs.
- `structure.ts`, `items.ts`: chapters, passages, paragraph groups and Abridged items.
- `prompts.ts`, `promptfiles.ts`, `records.ts`: build each prompt, including the carried context.
- `steps.ts`, `checks.ts`: the next/accept loop, the checks and the one redo.
- `report.ts`, `cli.ts`, `settings.ts`, `util.ts`: the viewer and report, the commands, defaults and helpers.

## What a book folder contains

Generated data lives outside the skill (default `./library/books/<id>`), and holds the book's text, so keep it out of anything you share.

| File | Contents |
|---|---|
| `source.epub`, `book.json` | The input and the extracted Original (chapters, blocks with IDs). |
| `plan.json` | Settings, structure and warnings. Editable until you approve. |
| `summaries/cNN.json` | One file per chapter: Essence, and Digest and Abridged per passage, each item with its trace. |
| `log.jsonl` | One event per line: structure decisions, checks, redos, "longer by choice", inputs read, carried-context IDs, counts, trace fallbacks. |
| `viewer.html`, `report.md`, `notes.md` | The reader, the numbers per level and check statistics, and your checklist (never overwritten). |
| `work/` | Prompts, answers, accepted step records and pending steps. |

## Checks and retries

Right after each generation the scripts check: missing or extra IDs (Abridged), length over target without a stated reason, a summary longer than its own source, and numbers written in digits that don't appear in the Original. A failed check gets one redo with the reason given to the model. If it fails again, the better version is kept and logged as "check failed". An Abridged item still missing becomes "(not summarized: see the Original)". Invalid trace labels fall back to the whole passage or chapter and are logged, with no redo.

## Developing

Edit `src/*.ts`, then run `node build.mjs` to regenerate `scripts/`. Keep to erasable TypeScript (no enums or parameter properties), since the build only strips types. There is no automated test suite yet; the skill was checked on two public-domain EPUBs (Russell, Mill) with a stand-in answerer, and the pilot chapter was run for real.
