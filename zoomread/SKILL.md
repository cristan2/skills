---
name: zoomread
description: Build a four-level fast-reading version of a non-fiction EPUB (Essence, Digest, Abridged, Original) with traces from each summary sentence back to the text, plus a four-panel HTML viewer. Use when the user wants to fast-read, summarize or "zoom read" a book, or gives you an EPUB to run ZoomRead on. Resumable.
---

# ZoomRead

Reads an EPUB at four compaction levels: **Essence** (one paragraph per chapter), **Digest** (one paragraph per passage), **Abridged** (about one sentence per paragraph), and the **Original**. Scripts do everything deterministic. You (and subagents) only write the summaries from prompt files the scripts prepare. The rules for the summaries live in `prompts/`; do not restate them here or from memory.

Needs Node 20 or later. The command is `node <skill folder>/scripts/zoomread.mjs <command> ...` (`help` lists the commands). Below, `zr` stands for that. Every command prints JSON.

## Never

- Rewrite, retype or "clean up" the Original. Only `extract` writes `book.json`.
- Write a summary yourself outside a prompt file's instructions. Every summary comes from `next` → prompt file → answer file → `accept`.
- Publish book text anywhere (no Artifact, no upload). Everything stays in the book folder.
- Start a step the scripts have not prepared, or run chapters out of reading order.

## Flow

The book folder (default `./library/books/<id>`) holds all state, so you can stop and resume at any point. When asked to continue, run `zr status <dir>` and pick up at the first step below that is not done.

1. **Extract.** `zr extract <book.epub>`. Show the user the title, chapter count, word count and any `issues`.
2. **Structure.** `zr structure <dir>` (add `--guidance "..."` if the user gave a note about emphasis, and `--model "<your model name>"` so the report records it).
   - If it returns `needs-topic-shifts`, some long chapters have no subheadings. Each request in the manifest has a `promptFile` and an `answerFile`. Answer every request (write only the JSON the prompt asks for). They are independent; with many requests, hand batches to subagents. Then run `zr structure <dir>` again, with the same `--guidance` and `--model` flags, until it returns `plan-written`.
3. **Plan review. Stop and ask the user.**
   - Run `zr outline <dir>` and show the chapters, skippable chapters (with reasons), passages and warnings.
   - A warning marked `[BLOCKING]` must be shown and explained in plain words; approve only if the user agrees, with `--accept-warnings`.
   - The user may edit `plan.json`: `guidance`, `lengthPreference`, `contentRules`, `originalFit`, `model`, or mark a chapter `"skippable": true`. Do not edit it for them unless asked.
   - When they approve: `zr approve <dir>`.
4. **Pilot.** Generate only the first non-skippable chapter (step 5 for one chapter), run `zr report <dir>`, then stop. Tell the user to open `viewer.html`, judge it against `notes.md`, and say whether to adjust `prompts/` or settings before the whole book. If anything changes, redo the pilot chapter: delete that chapter's files under `work/steps/`, `work/pending/` and `summaries/`, with the user's OK.
5. **Generate, one subagent per chapter, strictly one after another in reading order.** Use `zr next <dir>` to see which chapter is next. Start the subagent with the brief below, wait for it to finish, run `zr report <dir>`, then start the next chapter. Keep your own context small: do not read prompt files or answers yourself.
6. **Finish.** When `next` says `all-done`, run `zr report <dir>` once more. Tell the user where `viewer.html`, `report.md` and `notes.md` are, and give the headline numbers from `report.md`.

## Subagent brief (one per chapter)

> You are generating the summaries for chapter `<cNN>` of the ZoomRead book in `<dir>`. Repeat until done:
> 1. Run `node <skill>/scripts/zoomread.mjs next <dir> --chapter <cNN>`.
> 2. If `status` is `step`: read the whole `promptFile`, do exactly what it says, and write only the JSON answer to `answerFile`. Then run `... accept <dir> <stepId>`.
> 3. If `accept` returns `redo`, run `next` again (the new prompt names the problems) and answer again. Only one redo is allowed per step.
> 4. If `status` is `chapter-done`, stop. If it is `blocked` or `error`, stop and report it.
>
> Touch no files except answer files. Do not read the book, other chapters or the scripts. Finish with one line: steps done, redos, and any "check failed" results.

## What the files are

See `reference/formats.md` for the book folder layout and ID conventions. The numbers that tune the output are the *(default)* values in `prompts/targets.json` (lengths), `plan.json` (structure rules, carried-context budget, how much Original Digest and Essence read) and the level files in `prompts/levels/`.

## Developing the skill

Source is in `src/*.ts`. `node build.mjs` (Node 22.13+) regenerates the dependency-free `scripts/` that the skill runs. Edit `src`, rebuild, and commit both.
