# ZoomRead skill: rework plan

> **Done.** All eight tasks landed on 2026-12-06, one commit each (`ee47390` to `e50eeaa`). The first real pilot followed (see "Known issues" in `../CLAUDE.md`). This file is now a record of the decisions; `../CLAUDE.md` holds the current context.

Decided with the owner on 2026-12-05, in a design session held in the ZoomRead app's repository (`C:\Proiecte\zoomreader`). The skill stays a separate, simplified companion to the app. It keeps the app's summarization rules and goals, but drops the settings and the workarounds that only a small local model needs, and uses the session model's large context.

## Where the rules come from

- The app's `prompts/` stay the one source of the summarization rules. The app's `npm run export-skill-rules -- C:\Proiecte\skills\zoomread` (its step C1, milestone "Skill companion") writes `prompts/rules.md` here. Never edit that file by hand: re-run the export, then commit the result here.
- Every summary prompt gets three layers, in this order:
  1. `prompts/rules.md`, the export.
  2. `prompts/overrides.md`, the owner's own changes, headed "These take precedence over the rules above". Optional. The export never touches it. Use it to loosen or tighten a rule for a hosted model, or to change a length.
  3. The run's **guidance**: whatever extra instruction the user gives in the request. It changes emphasis, never facts. Record it in the output.
- The exported rules hold no numbers the code reads. Lengths are prose only, so `overrides.md` controls them fully.

## Tasks

Each is one change, in this order.

1. **Make the repository.** `git init` in `C:\Proiecte\skills`, one folder per skill. In `.gitignore`: `library/` (generated book data) and `.claude/` (the install junction). Move `zoomread-skill-requirements.md`, `zoomread-skill-prototype-plan.md` and `zoomread-skill-prototype-implementation.md` into `zoomread/docs/history/`, and add a note at the top of the requirements saying the rules now come from the app's export (this plan). Keep the skill's current folder structure.
2. **Remove the settings.** Drop `lengthPreference`, `contentRules`, `originalFit`, `structureRules` and `carriedContextBudget` from `plan.json`, and fix their values in code as the app's defaults:
   - Content rules: list and quote paraphrase, table keep, figure keep (caption only), footnote and epigraph drop. Keep and drop stay code behaviour.
   - Passages split above ~2,500 words and combined below ~300.
   - Digest and Essence always read the whole Original they cover.
   - `guidance` and `model` stay.
3. **Use the exported rules.** Replace `prompts/rules.md` and the level files' rule text with the export, and add the `overrides.md` and guidance layers. Delete `prompts/targets.json` and the length-target check.
4. **Topic shifts in one call per section.** Send the whole long section, with no windows and no overlap. The model still only proposes, and code picks the cuts.
5. **One step per chapter.** `next` writes one prompt file per chapter:
   - the three rule layers,
   - the carried context, untrimmed: all earlier Essences plus the previous chapter's Digests,
   - the chapter's Original, split into its passages and paragraph groups, each with its IDs.

   The answer holds, in this order, the Abridged of every passage, the Digest of every passage, then the Essence. Chapters still run strictly in reading order, one subagent per chapter. `accept` saves into the unchanged `summaries/cNN.json` shape, so the viewer needs no change.
6. **Checks.** Run, on the whole chapter answer:
   - missing or extra Abridged items,
   - a summary longer than its own source,
   - a Digest longer than its passage's Abridged,
   - the number check,
   - invalid trace labels (fall back to the whole passage or chapter, with no redo).

   One redo, asking only for the parts that failed, with the reasons. Then keep the better version and log "check failed". A still-missing item becomes "(not summarized: see the Original)".
7. **Book overview.** After the last chapter, one step over all the Essences writes `summaries/overview.json`, using the export's overview rules. It gets the number check. The viewer shows it as a "Book" entry at the top of the chapter list, in the Essence panel.
8. **The flow in SKILL.md.**
   - One stop: show the outline, the skippable chapters and the warnings, and go ahead on the user's OK. Blocking warnings still need it explicitly.
   - The pilot chapter is offered, not required.
   - Update README.md and `reference/formats.md` to match.

## Testing

Manual runs only, on the public-domain books in the app's `fixtures/epub/` (Russell, Mill). Optional: the mechanical stand-in answerer from the first build session (see `docs/history/`) exercises `accept`, the redo and the fallbacks without a model. Rerun it after tasks 5 and 6.

## Not now

- The book map (chapter labels, builds-on).
- A shareable standalone viewer built from the app's reader, planned later in the app's "Skill companion" milestone. Until then the skill keeps its own `assets/viewer.html`.
