# Book folder and ID conventions

These follow the ZoomRead app's sample book so the two outputs can be compared, but the skill's files are its own.

```
<book folder>/
  source.epub         copy of the input
  book.json           the Original: chapters → blocks (id, type, text, html). Written once by `extract`.
  plan.json           the plan: `language`, `guidance`, `model` + structure (chapters, passages, paragraph groups) + warnings.
                      `approvedAt` is set by `approve`, on the user's go at the plan review.
  log.jsonl           one JSON object per event (structure decisions, checks, redos,
                      inputs read, carried-context ids, counts, trace fallbacks, coverage, dropped content)
  summaries/cNN.json  per chapter: essence[], passages[{passageId, abridged[], digest[]}], status
  summaries/overview.json  the book overview: paragraphs[{id: o:<n>, text}], status, attempts, inputs
                      (the Essence ids it was written from), counts
  viewer.html         standalone four-panel reader (open by double-click)
  report.md           numbers per level and check statistics (rebuilt by `report`)
  notes.md            the reader's checklist; created once, never overwritten
  work/               chapter prompts and answers (cNN.chapter.a1.*), accepted records per part
                      (cNN-sNN.abridged, cNN-sNN.digest, cNN.essence), pending steps, topic-shift requests
```

## IDs

| What | Form | Example |
|---|---|---|
| Chapter | `cNN` | `c07` |
| Block (paragraph-level, fixed at extraction) | `cNN-pNNNN` | `c07-p0042` |
| Block range | `cNN-pNNNN..pNNNN` | `c07-p0012..p0031` |
| Passage | `cNN-sNN` | `c07-s02` |
| Abridged item | `a:<block range covered>` | `a:c07-p0004..p0005` |
| Digest sentence | `d:<passage>:<n>` | `d:c07-s02:3` |
| Essence sentence | `e:<chapter>:<n>` | `e:c07:1` |

Every summary item has `trace: {refs, fallback}`: block range (Abridged), Abridged item ids (Digest) or passage ids (Essence). In the answer, Digest sentences cite item ids and Essence sentences passage ids. `fallback: true` means the model gave no valid label and the trace is the whole passage (Digest) or chapter (Essence).

## Differences from the app, on purpose

- No plan versions and no reuse across versions: `plan.json` is a single plan.
- One call per chapter writes all three levels (no 25-item cap), Digest and Essence always read the whole Original they cover, and the carried context (all earlier Essences, the previous chapter's Digests) is never trimmed.
- The model is whatever model runs the session; record it in `plan.json` → `model`.
