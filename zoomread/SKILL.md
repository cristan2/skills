---
name: zoomread
description: Build a four-level fast-reading version of a non-fiction EPUB (Essence, Digest, Abridged, Original) with traces from each summary sentence back to the text, plus a four-panel HTML viewer. Use when the user wants to fast-read, summarize or "zoom read" a book, or gives you an EPUB to run ZoomRead on. Resumable.
---

# ZoomRead

Reads an EPUB at four compaction levels: **Essence** (one paragraph per chapter), **Digest** (one paragraph per passage), **Abridged** (about one sentence per paragraph), and the **Original**. Scripts do everything deterministic. You (and subagents) only write the summaries from prompt files the scripts prepare. The rules for the summaries live in `prompts/` (`rules.md` exported from the ZoomRead app, optional `overrides.md`); do not restate them here or from memory.

Needs Node 20 or later. The command is `node <skill folder>/scripts/zoomread.mjs <command> ...` (`help` lists the commands). Below, `zr` stands for that. Every command prints JSON.

## Never

- Rewrite, retype or "clean up" the Original. Only `extract` writes `book.json`.
- Write a summary yourself outside a prompt file's instructions. Every summary comes from `next` → prompt file → answer file → `accept`.
- Publish book text anywhere (no Artifact, no upload). Everything stays in the book folder.
- Start a step the scripts have not prepared, or run chapters out of reading order.

## Flow

The book folder (default `./library/books/<id>`) holds all state, so you can stop and resume at any point. When asked to continue, run `zr status <dir>` and pick up at the first step below that is not done. There is **one stop**, the plan review in step 3. Once the user has said go, run to the end without asking again.

1. **Extract.** `zr extract <book.epub>`. Tell the user the title, chapter count, word count and any `issues`, and go on.
2. **Structure.** `zr structure <dir>` (add `--guidance "..."` if the user gave a note about emphasis, and `--model "<your model name>"` so the report records it).
   - If it returns `needs-topic-shifts`, some long sections have no subheadings. There is one request per long section, each with a `promptFile` and an `answerFile`. Answer every request (write only the JSON the prompt asks for). They are independent; with many requests, hand batches to subagents. Then run `zr structure <dir>` again, with the same `--guidance` and `--model` flags, until it returns `plan-written`.
3. **Plan review: the one stop.** Run `zr outline <dir>` and show the user, in one message:
   - the chapters to summarize, with their word counts, and the skippable chapters with their reasons;
   - every warning. Explain a `[BLOCKING]` one in plain words;
   - a rough cost: budget about 30,000 tokens per chapter (the subagent's own overhead, the rules and the carried context) plus about 10 tokens per word of the chapter, then add the book overview (one small call). Give the total for the chapters to summarize and say it is an estimate. Measured once: in the first real pilot, a 3,000-word chapter with one redo took about 62,000 subagent tokens;
   - an offer: generate the whole book now, or the first chapter as a pilot first.

   They may edit `plan.json` before saying go (`guidance`, `model`, or `"skippable": true` on a chapter); do not edit it for them unless asked. On their go, run `zr approve <dir>`. If there is a blocking warning, approve only if they explicitly accept it, with `--accept-warnings`.
4. **Generate, one subagent per chapter, strictly one after another in reading order.** Use `zr next <dir>` to see which chapter is next. Start the subagent with the brief below, wait for it to finish, run `zr report <dir>`, then start the next chapter. Keep your own context small: do not read prompt files or answers yourself.
   - If the user chose the pilot, stop after the first chapter: run `zr report <dir>`, tell them to open `viewer.html` and judge it against `notes.md`, and ask whether to go on or adjust `prompts/overrides.md` or the guidance first. If anything changes, redo the pilot chapter: delete its files under `work/steps/` (`cNN-*` and `cNN.essence.json`), `work/pending/` and `summaries/`, with the user's OK.
5. **Book overview.** After the last chapter, `next` returns the `overview` step. Answer it the same way (read the `promptFile`, write the JSON to `answerFile`, then `zr accept <dir> overview`; on `redo`, run `next` and answer again). It is one small prompt, so you may answer it yourself.
6. **Finish.** When `next` says `all-done`, run `zr report <dir>` once more. Tell the user where `viewer.html`, `report.md` and `notes.md` are, and give the headline numbers from `report.md`.

## Subagent brief (one per chapter)

> You are generating the summaries for chapter `<cNN>` of the ZoomRead book in `<dir>`.
> 1. Run `node <skill>/scripts/zoomread.mjs next <dir> --chapter <cNN>`. If `status` is `chapter-done`, stop. If it is `blocked` or `error`, stop and report it.
> 2. If `status` is `step`: read the whole `promptFile`, do exactly what it says, and write only the JSON answer to `answerFile`: the Abridged of every passage, then the Digest of every passage, then the Essence. Then run `... accept <dir> <stepId>`.
> 3. If `accept` returns `error` because the answer is not valid JSON, fix the answer file and run `accept` again. If it returns `redo`, run `next` again: the new prompt names the failed parts and why; answer with only those parts. Only one redo is allowed.
>
> Touch no files except answer files. Do not read the book, other chapters or the scripts. Finish with one line: passages done, redos, and any "check failed" or missing results.

## What the files are

See `reference/formats.md` for the book folder layout and ID conventions. Lengths and the other summarization rules come from `prompts/rules.md`; the owner changes them in `prompts/overrides.md`. Structure sizes and content rules are fixed in code.

## Developing the skill

Source is in `src/*.ts`. `node build.mjs` (Node 22.13+) regenerates the dependency-free `scripts/` that the skill runs. Edit `src`, rebuild, and commit both.
