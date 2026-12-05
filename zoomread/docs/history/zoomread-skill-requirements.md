> **History.** This file is kept as a record of the first build. The summarization rules now come from the ZoomRead app's `npm run export-skill-rules` (see `zoomread/docs/REWORK.md`).

# ZoomRead skill: requirements

A standalone copy of the reading-and-summarizing requirements for the ZoomRead skill. It's taken from the ZoomRead app's design on 2026-11-21 and **deliberately has no links back to that project**. From now on the two may drift apart. Anything learned in the skill that should change the app goes back to the app as an ordinary design decision.

App-only concerns are left out on purpose: contract, storage, plan versions, job queue, app UI, local runtime. The data shapes, file layout and scripts are the skill's own choice.

Numbers marked *(default)* are starting values to tune, not fixed rules.

---

## 1. Goal

Let a person fast-read a book, mainly non-fiction, by reading each part of it at one of four **compaction levels**. They read mostly at the compact levels, and click down to more detail, or to the original text, only where they need it.

## 2. Vocabulary

| Term | Meaning | Avoid |
|---|---|---|
| **Book** | One source file (EPUB) plus its extracted structure. | document, file |
| **Part** | An optional grouping of chapters; a label only, never summarized. | volume |
| **Chapter** | A top-level entry of the table of contents (the second level when the top level is Parts). | unit |
| **Section** | A run of a chapter's content under one of its subheadings; a chapter without subheadings has one implicit section. | subchapter |
| **Skippable chapter** | Front or back matter with no argument of its own; it gets no summaries and is read only in the Original. | hidden chapter |
| **Passage** | The unit summaries are anchored to: usually one section; long sections are split into several passages, and tiny neighbouring sections are combined into one. | chunk, segment |
| **Paragraph group** | A run of consecutive very short paragraphs treated as one paragraph when summarizing. | merged paragraph |
| **Topic shift** | A point inside a section without subheadings where the text moves to a new subject; long sections are split there. | break |
| **Compaction level** | One way of reading the book, from the full text down to its essence, each defined by a short plain-language instruction. | mode, zoom level |
| **Summary** | Any generated text at levels 1–3; never the name of a single level. | |
| **Trace** | The link from a summary sentence to the items in the level below that it came from. | reference, mapping |
| **Carried context** | Summaries of what came before, given to the model as background while summarizing. | rolling summary, memory |
| **Length target** | The approximate size a level asks for, which a summary may exceed when keeping to it would lose or distort an idea. | limit, cap, ratio |
| **Check** | An automatic test of a summary right after it's generated. | validation |
| **Content rules** | Per content type, whether summaries drop it, keep it as is, or paraphrase it inline. | filters |
| **Guidance** | A free-text note for one book added to every prompt (e.g. "focus on practical advice"). It changes emphasis, never facts. | custom prompt |

## 3. The four compaction levels

Exactly four, numbered from most compact. All four are always produced.

| # | Level | Anchored to | Instruction (standard length) |
|---|---|---|---|
| 1 | **Essence** | chapter | One paragraph. The **first sentence is the chapter's main point**, and the following sentences are the key ideas behind it. Reading only the first sentence of each Essence gives the book's argument. |
| 2 | **Digest** | passage | One short paragraph per passage, so a chapter reads as a short walk through its argument. |
| 3 | **Abridged** | paragraph or paragraph group | The original cut down item by item, in its own order: roughly one sentence per paragraph or paragraph group. |
| 4 | **Original** | — | The book's own text, exactly as extracted. |

- Levels are defined by **instructions, never percentages**. Hard ratios give useless results on some books.
- **Length targets** (all *(default)*), with three length preferences:

  | Level | Shorter | Standard | Longer |
  |---|---|---|---|
  | Essence | 2–3 sentences | 3–5 sentences | 5–8 sentences |
  | Digest (per passage) | 2–3 sentences | 3–5 sentences | 5–8 sentences |
  | Abridged (per item) | 1 sentence, ≲15 words | 1 sentence, ≲25 words | ≤2 sentences |

  Define these numbers **once**, and have both the instructions and the checks read them.
- **Always full sentences**, never fragments or telegraphic notes.

## 4. Extracting the Original

- **Code extracts the text exactly. The model never rewrites, re-types or "cleans up" the Original.** When the model helps with structure, it only proposes labels or break points by ID, and code makes the final decision.
- Every paragraph-level block gets a **stable positional ID** (for example `c07-p0042`), fixed once extracted, so traces never break.
- Content types come from the markup where it's clear:
  - paragraph, heading, list, table
  - figure and caption
  - quote (`<blockquote>`)
  - footnote or endnote (`epub:type`, `<aside>`)
  - epigraph and sidebar (when `epub:type` or class names say so)

  Everything else is prose.
- **Language:** from the EPUB's `dc:language`, falling back to detection. All summaries are written in the book's language.

## 5. Structure

Decide the structure once, **before any summarizing**. Never restructure mid-book and rewrite earlier summaries; that pays twice and makes results depend on reading order.

| Rule | Behaviour |
|---|---|
| Chapters | Top-level table-of-contents entries; the second level when the top level is Parts. |
| Sections | Runs under a chapter's highest subheading level. Deeper headings stay inside as headings. No subheadings means one implicit section. |
| Passages | A section is one passage. Sections over ~2,500 words *(default)* are split at topic shifts. Neighbouring sections under ~300 words *(default)* are combined. Original headings are always kept for display. |
| Topic shifts | Only long stretches without subheadings go to the model. It proposes where a new topic starts and how strong the shift is (weak / clear / strong). Code picks breaks that keep passages within the size limits, preferring strong shifts. With no usable break, split at the paragraph boundary nearest the middle. Topic labels are notes only, never shown as headings. |
| Paragraph groups | Runs of paragraphs each under ~40 words *(default)* are grouped, by rule, into groups of ~60+ words *(default)*. |
| Skippable chapters | Contents, copyright, dedication, acknowledgements, notes, bibliography, index, about the author: detected from EPUB landmarks and titles. Foreword, preface, introduction, conclusion and epilogue are **summarized normally** (they often hold the thesis). |
| Narrative chapters | Summarized like any other; their Essence says what the story illustrates. |
| Sidebars | Each sidebar becomes its own passage. |

**Warnings that should stop and ask for a structure review:**

- no usable table of contents and no headings
- fewer than 2 chapters, or one chapter holding most of the book
- more than about a quarter of the book needing model-based splitting
- extraction errors

## 6. Content rules (defaults)

They apply at the Abridged level. At Digest and Essence, whatever is kept simply feeds into the text.

| Content | Default |
|---|---|
| Lists | Paraphrased into a sentence, or kept as a shortened list when the items *are* the content. |
| Tables | Kept as they are (condensing data invites made-up numbers). |
| Quotes | Paraphrased into the flow. |
| Epigraphs | Dropped. |
| Figures | Caption only; figures without a caption are dropped. |
| Footnotes and endnotes | Dropped. |

Each can be switched per book to drop, keep as is, or paraphrase inline.

## 7. Generation

**Order: bottom-up, strictly in reading order.** For each passage, Abridged, then Digest. After a chapter's last passage, its Essence. Then the next chapter.

**What each level reads:** the level directly below it, **plus the Original it covers whenever that fits**. A summary made only from another summary repeats its omissions and mistakes.

| Level | Reads |
|---|---|
| Abridged | the passage's Original paragraphs and paragraph groups |
| Digest | the passage's Abridged sentences + the passage's Original |
| Essence | the chapter's Digests + the chapter's Original when it fits |

**Carried context: nothing is summarized in isolation.** Every step gets background built from summaries that already exist, in priority order:

1. the Abridged sentences from earlier steps of the same passage
2. the Digests of the chapter's earlier passages
3. the previous chapter's Digests in full
4. the Essences of all earlier chapters

The book title and the current chapter and section titles are always included.

- Budget ~1,500 tokens *(default)*. Trim the lowest-priority group first. Within a group, keep the first item and the most recent ones and drop the middle, because openings often state the thesis.
- Label it "for reference only; don't summarize this".
- Record which items went in, by ID.

**Prompt layout**, in this order:

1. Rules and the level instruction (worded for the length preference), only the content rules for content types present, and "write in the book's language".
2. Guidance, labelled as able to change emphasis but never add facts.
3. Carried context, labelled as reference only.
4. The source items, each with a short label (`A1`, `A2`… for Abridged sentences; `P1`, `P2`… for passages).

**Answer shapes** (structured JSON):

- **Abridged:** one entry per paragraph or paragraph group ID, with its text and an optional `why_longer`.
- **Digest:** a list of sentences, each with `from`: the labels of the Abridged sentences it uses.
- **Essence:** a list of sentences, each with `from`: the labels of the passages it uses.

Each list item is one sentence. Map labels back to permanent IDs in code; models copy short labels far more reliably than long IDs.

*Small local models only:* size calls to the context window, and cap Abridged at about 25 items per call. A strong model can take a whole passage at once.

## 8. Faithfulness, traces and checks

**Faithfulness rules** for the model:

- Use only what the text says. Keep figures, names and study names exactly.
- **When accuracy and size conflict, accuracy wins.** A summary may go over its length target if it gives a short reason (`why_longer`), recorded as "longer by choice".
- Write in full sentences, in the book's language.

**Traces:**

- Abridged → its paragraph or group (exact by construction).
- Digest → Abridged sentences.
- Essence → passages.

A missing or invalid trace falls back to the whole passage (Digest) or the whole chapter (Essence), with a note. Optionally record coverage, meaning source items that no sentence draws on.

**Checks**, right after each generation:

- **Missing or extra IDs** (Abridged): redo only the missing items.
- **Over the length target without a reason**, or **longer than its own source** (the only hard length failure).
- **Number check:** every number written in digits must appear in the Original the summary covers (the paragraph for Abridged, the passage for Digest, the chapter for Essence). Formatting variants are equal: "1,000" = "1000", "50%" = "50 percent". Numbers written as words aren't checked.
- **Invalid trace labels:** use the fallback and note it. Don't redo.

**Retry rule:**

- A failed check gets **one** redo, with the reason given to the model.
- If it fails again, keep the version with fewer problems and record "check failed".
- An Abridged item still missing becomes "(not summarized: see the Original)".
- A chapter is never held back by one bad item.

## 9. Reading

- **Four panels, left to right:** Essence | Digest | Abridged | Original.
- Clicking a sentence opens the next panel to the right, scrolled to its highlighted trace.
- Panels scroll together by passage, with a way to switch that off. Panels can be collapsed.
- Skippable chapters appear collapsed in the Original only, with a one-line placeholder in the summary panels.

## 10. What to record

For judging and tuning, record:

- structure decisions (splits, combinations, groups, skippable chapters)
- dropped content
- check failures and redos
- "longer by choice"
- the inputs each summary read
- carried-context IDs
- word and sentence counts per level

## 11. Questions the skill can answer (for the app's benefit)

Optional, but these are the open questions the app's design would most like evidence on:

- Does reading mostly at Essence and Digest save time without losing the argument?
- Are the four levels clearly different (Digest isn't just a shorter Abridged)?
- Are the default length targets too long, right or too short, per level?
- Is ~1,500 tokens of carried context enough for good summaries?
- How often do checks fail, and which ones?
