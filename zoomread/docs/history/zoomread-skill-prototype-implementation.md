# ZoomRead skill: implementation history

Written 2026-11-23 at the end of the first build session, so the session can be compacted without losing what happened and why. Read this first when picking the work up again.

Sources this work came from, both in this folder:

- `zoomread-skill-requirements.md`: the standalone requirements (the main spec).
- `zoomread-skill-prototype-plan.md`: an earlier plan from a grilling session. It was found only partway through the build. Parts of it were adopted (see [Differences from the earlier plan](#differences-from-the-earlier-plan)); its Python and project-skill-location choices were not.

Reference project (read only, nothing reused as code): `C:\Proiecte\zoomreader` (`docs/SPEC.md`, `packages/contract/`).

## Where things are

| What | Where |
|---|---|
| The skill | `C:\Proiecte\skills\zoomread\` (see its `README.md` for usage and a file-by-file outline) |
| Project-level install | `C:\Proiecte\skills\.claude\skills\zoomread` is a **directory junction** to the folder above (a real symlink needed admin rights). A new session may be needed before `/zoomread` shows up. |
| Pilot output | `C:\Proiecte\skills\library\books\on-liberty-e88040cc\` (Mill, *On Liberty*). Generated data containing the book text; keep it out of anything shared. |
| Scratch test books | `...\scratchpad\mill` and `...\scratchpad\russell` under the session scratchpad: runs with a **stand-in answerer** (fake summaries). Disposable. |

## Decisions made with the user

1. **Who runs the LLM steps:** scripts build prompts and run checks; **a subagent per chapter, strictly one after another in reading order**, answers them. Uses the Claude Code session's model; no API key.
2. **Language:** Node + TypeScript, for now. Portability answer: write TS in `src/`, build to plain dependency-free JS in `scripts/` (`node build.mjs`, needs Node 22.13+ to build), so users need only Node 20+. No npm packages: own small ZIP reader and HTML parser.
3. **Comparability with the app:** same block IDs (`c07-p0042`), same summary ID scheme (`a:` / `d:` / `e:`), similar JSON shapes, plus a four-panel HTML viewer. The skill's files are its own, not the app's contract.
4. **"Original fits" limit:** Digest and Essence **always read the whole Original they cover**, to see what Claude's large context gives. The local-model limits can be restored through `plan.json` → `originalFit` (`digestMaxWords`, `essenceMaxWords`).
5. **Defaults I chose without a question** (the user agreed to proceed with them): dropped blocks get no Abridged item; kept-as-is content (default: tables) is copied verbatim by code with no model call; length check slack for Abridged words is 1.2×; "longer than source" ignores sources under 10 words; token estimate is words × 1.4 + 15%; a single `plan.json` with no versions; resumable; a run report with the model name.
6. **Pilot book:** Mill's *On Liberty* (public domain, from the app's fixtures). The user chose it knowing it triggers a blocking warning, and so accepted that warning for the run.

## What was built

All in `C:\Proiecte\skills\zoomread\`:

- **Extraction** (`zip.ts`, `html.ts`, `epub.ts`, `extract.ts`): EPUB → `book.json`. Chapters from the nav document (EPUB 3) or NCX (EPUB 2), Parts detected, block types from markup (paragraph, heading, list, table, figure, quote, footnote, epigraph, sidebar), stable positional IDs, language from `dc:language` with a small stop-word fallback. Images are not extracted.
- **Structure pass** (`structure.ts`, `items.ts`): skippable chapters (landmarks, titles, mostly-notes, nothing left after content rules), sections under the highest subheading level, sidebars as their own passages, combining under 300 words, splitting over 2,500 words at model-proposed topic shifts (windows of ~3,500 tokens with two paragraphs of overlap; code picks breaks by dynamic programming, preferring strong shifts, falling back to size balance), paragraph groups, warnings.
- **Generation** (`steps.ts`, `prompts.ts`, `records.ts`, `promptfiles.ts`): `next` writes a self-contained prompt file in the app's layout (rules and level instruction, guidance, carried context, source) and `accept` validates the answer. Order is bottom-up: per passage Abridged then Digest, then the chapter's Essence.
- **Carried context:** groups 2–4 of the requirements (earlier Digests of the chapter, the previous chapter's Digests, earlier Essences), ~1,500-token budget, first and most recent items kept, IDs recorded. **Group 1 (earlier Abridged calls of the same passage) is never used**, because a whole passage is one call.
- **Checks** (`checks.ts`): missing or extra IDs (extras ignored and logged), over the length target without `why_longer`, longer than its own source, number check (digits only, formatting variants equal), invalid trace labels fall back with no redo. One redo per failed step (Abridged redoes only the failing items); then the better version is kept and logged "check failed"; a still-missing Abridged item becomes "(not summarized: see the Original)".
- **Report and viewer** (`report.ts`, `assets/viewer.html`): `viewer.html` (standalone, click-to-trace, collapsible panels, scroll sync by passage, skippable chapters Original-only, last chapter remembered in `localStorage`), `report.md` (rebuilt each time), `notes.md` (checklist, created once, never overwritten), `log.jsonl`.
- **Prompts** (`prompts/`): `rules.md`, three level files, `topic-shifts.md`, `targets.json`. These are **first drafts, not yet reviewed by the user**.
- `SKILL.md` (the flow, subagent brief), `README.md`, `reference/formats.md`, `build.mjs`.

## How it was tested

- **No automated tests and no type-check** (`tsc` was not run; the build only strips types).
- Extraction run on both public-domain fixtures (Russell, Mill) in `C:\Proiecte\zoomreader\fixtures\epub\`: chapter lists, skippable detection and block types looked right.
- Structure pass and topic-shift flow run on both, first with fake answers, then for real on Mill.
- Generation loop run end to end with a **mechanical stand-in answerer** on both books, including deliberately failing answers (bad numbers, missing IDs, invalid labels): the redo, fallback and ordering/blocking logic all behaved as designed.
- Viewer opened in the browser pane; render and click-to-trace confirmed on stand-in data and then on the real pilot.
- **Real pilot:** only Mill's Introduction (chapter `c02`, 3 passages) has real summaries.

### Pilot results (Mill, Introduction)

- 13 Abridged items, 12 Digest sentences, a 4-sentence Essence (98 words).
- Averages: Abridged 25.7 words per item, Digest 17.9, Essence 24.5. Digest is about 65% of the Abridged text.
- 2 redos (an Abridged length failure and a Digest "longer than source" failure), 0 steps left failing, 0 trace fallbacks, 0 coverage gaps.
- **9 of 13 Abridged items used "longer by choice"** (over the ~25-word target, with a reason).
- Quality of the summaries has **not** been judged by the user yet (`notes.md` is the checklist).

## Findings (evidence for the app, requirements §11)

1. **The "too much model splitting" warning trips on both fixtures** (89% for Russell, 92% for Mill). Both have chapters of 2.5k–16k words without subheadings, so the 2,500-word limit splits nearly everything. The same rule is in the app; a book of 3–4k-word chapters with no subheadings will always need review.
2. **Abridged leans on `why_longer`** (9 of 13 in the pilot). Either the ~25-word standard target is tight for dense paragraphs, or the model treats the escape hatch as routine. Needs a longer chapter to tell.
3. **"Longer than its source" is stricter than it should be for Digest**: a 112-word Digest was rejected against its 84-word Abridged source even though Digest also reads the Original. The rule follows the requirements; the app may want it relative to the Original, or looser.
4. Carried context averaged ~120 tokens on the pilot chapter (budget 1,500), so the budget was never tested. It only starts to bind in later chapters.
5. Whether reading at Essence/Digest saves time without losing the argument is **not yet answered**: it needs the full book and the user's reading.

## State of the pilot book

- Plan approved (with `--accept-warnings`) on 2026-11-22. `plan.json` has 12 chapters, 6 skippable, 27 passages, `model` set to `claude-sonnet-5-5`.
- All 29 topic-shift answers exist (written by three subagents plus one I wrote by hand). Those subagent batches overlapped and one request (`c08-p0001.w1`) was missed; it was filled in. That was a batching slip, not a script bug.
- Only chapter `c02` is generated. Chapters `c05`–`c09` (I–V) are pending. Next step, per `SKILL.md`: the user judges the pilot, then run chapters in order with one subagent each.
- The user has **not** yet reviewed the plan outline for this book in detail (it was shown to me, and the summary given, but approval was inferred from their book choice).

## Known gaps and risks

- **Untested paths:** kept-as-is tables and figures, sidebars, footnote handling in a real EPUB with notes inline, `none` TOC fallback, Part detection on a book with real Parts, language-mismatch warning, EPUB 2 NCX, more than one content rule changed. None of the fixtures exercise them.
- **Sentence splitter and the length checks are tuned for English.** A non-English book may be mis-measured.
- **Images and figures are not extracted**; the viewer shows captions only. The viewer's "reading position remembered" is only the last chapter, not the passage.
- **Plan editing is manual JSON.** Marking a chapter `skippable: true` is safe; flipping it back needs `structure --redo`, which also rebuilds the plan and discards edits.
- **Editing prompts affects only later steps.** No fingerprint-based invalidation of existing summaries (the fingerprints are recorded in the step records but nothing reads them yet).
- **The build prints an `ExperimentalWarning`** from Node's `stripTypeScriptTypes` (harmless; build time only).
- **Background servers:** two throwaway Node HTTP servers for viewing the viewer were started on ports 8765 and 8766. They may still be running; they are not part of the skill.
- **The junction is not portable** to other machines.

## Differences from the earlier plan

Adopted: plan-review stop, pilot on chapter 1 first, one subagent per chapter in order, a real ~1,500-token carried-context budget, `log.jsonl`, `notes.md` checklist (never overwritten), local-only viewer, book text never published.

Not adopted: Python scripts (user chose Node + TS), skill location (`C:\Proiecte\skills\zoomread` rather than `zoomreader\.claude\skills`), `plan.draft.yaml` (a single `plan.json` instead, since there is no YAML library and no plan versions), `prompts/targets.yaml` (JSON instead), the tiny generated test EPUB (the two public-domain fixtures were used), `library/` and `.gitignore` in the zoomreader repo (the output lives in `C:\Proiecte\skills\library\`; there is no git repo here yet).

## Open items for the next session

1. The user reads the pilot in `viewer.html` and fills in `notes.md`.
2. The user reviews the prompt files in `zoomread/prompts/` (round-E style "agent with human review"), and decides whether to tune `targets.json` (especially the Abridged ~25-word standard) before the full run.
3. Decide whether to relax the Digest "longer than source" check.
4. Run chapters `c05`–`c09` in order (one subagent each), then `report`.
5. Optionally: add tests, a type-check step, a small test EPUB that exercises tables, sidebars and notes, and a passage-level reading position in the viewer.
6. Record the findings above where the app's design decisions live (e.g. an ordinary design decision in `C:\Proiecte\zoomreader`, as the requirements file asks).
