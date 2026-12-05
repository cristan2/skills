# Book folder and ID conventions

These follow the ZoomRead app's sample book so the two outputs can be compared, but the skill's files are its own.

```
<book folder>/
  source.epub         copy of the input
  book.json           the Original: chapters → blocks (id, type, text, html). Written once by `extract`.
  plan.json           the editable plan: settings + structure (chapters, passages, paragraph groups) + warnings.
                      `approvedAt` is set by `approve`.
  log.jsonl           one JSON object per event (structure decisions, checks, redos, longer-by-choice,
                      inputs read, carried-context ids, counts, trace fallbacks, coverage, dropped content)
  summaries/cNN.json  per chapter: essence[], passages[{passageId, abridged[], digest[]}], status
  viewer.html         standalone four-panel reader (open by double-click)
  report.md           numbers per level and check statistics (rebuilt by `report`)
  notes.md            the reader's checklist; created once, never overwritten
  work/               prompts, answers, accepted step records, pending steps, topic-shift requests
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

Every summary item has `trace: {refs, fallback}`: block range (Abridged), Abridged item ids (Digest) or passage ids (Essence). `fallback: true` means the model gave no valid label and the trace is the whole passage (Digest) or chapter (Essence).

## Differences from the app, on purpose

- No plan versions and no reuse across versions: `plan.json` is a single plan.
- Passages are one whole call each (no 25-item cap) and Digest/Essence read the whole Original they cover (`originalFit` in `plan.json` can restore the local-model limits).
- The model is whatever model runs the session; record it in `plan.json` → `model`.
