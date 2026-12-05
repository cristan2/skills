// Accepted step results on disk, and the carried context built from them.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { CARRIED_CONTEXT_BUDGET } from "./settings.ts";
import type { Plan } from "./structure.ts";
import type { PlanChapter } from "./items.ts";
import { countWords, estimateTokens, readJson, writeJson } from "./util.ts";

export interface Trace {
  refs: string[];
  fallback: boolean;
}

export interface SummaryItem {
  id: string;
  text: string;
  trace: Trace;
  covers?: string;
  notSummarized?: boolean;
  whyLonger?: string;
  /** Kept as is by a content rule, not written by the model. */
  verbatim?: boolean;
  /** Left with a failed check after its one redo. */
  checkFailed?: string[];
}

export interface StepRecord {
  stepId: string;
  level: "abridged" | "digest" | "essence";
  chapterId: string;
  passageId?: string;
  items: SummaryItem[];
  attempts: number;
  fingerprint: { rules: string; level: string };
  inputs: string[];
  originalIncluded: boolean;
  carriedContext: string[];
  carriedContextTokens: number;
  counts: { words: number; sentences: number; sourceWords: number };
  doneAt: string;
}

export const stepFile = (dir: string, stepId: string) => join(dir, "work", "steps", `${stepId}.json`);

export function loadRecord(dir: string, stepId: string): StepRecord | undefined {
  const f = stepFile(dir, stepId);
  return existsSync(f) ? (readJson(f) as StepRecord) : undefined;
}

export function saveRecord(dir: string, rec: StepRecord): void {
  writeJson(stepFile(dir, rec.stepId), rec);
}

export const abridgedStepId = (passageId: string) => `${passageId}.abridged`;
export const digestStepId = (passageId: string) => `${passageId}.digest`;
export const essenceStepId = (chapterId: string) => `${chapterId}.essence`;

export interface ChapterSummaries {
  chapterId: string;
  essence: SummaryItem[];
  passages: { passageId: string; sectionTitle?: string; abridged: SummaryItem[]; digest: SummaryItem[] }[];
}

export function chapterSummaries(dir: string, ch: PlanChapter): ChapterSummaries {
  const out: ChapterSummaries = { chapterId: ch.id, essence: [], passages: [] };
  out.essence = loadRecord(dir, essenceStepId(ch.id))?.items ?? [];
  for (const p of ch.passages) {
    const entry: ChapterSummaries["passages"][number] = {
      passageId: p.id,
      abridged: loadRecord(dir, abridgedStepId(p.id))?.items ?? [],
      digest: loadRecord(dir, digestStepId(p.id))?.items ?? [],
    };
    if (p.sectionTitle !== undefined) entry.sectionTitle = p.sectionTitle;
    out.passages.push(entry);
  }
  return out;
}

// ------------------------------------------------------------------ carried context

interface CtxItem {
  text: string;
  ids: string[];
}

function trimGroup(items: CtxItem[], budgetTokens: number): { kept: CtxItem[]; gap: boolean } {
  const cost = (i: CtxItem) => estimateTokens(countWords(i.text));
  const total = items.reduce((a, i) => a + cost(i), 0);
  if (total <= budgetTokens) return { kept: items, gap: false };
  if (!items.length || cost(items[0] as CtxItem) > budgetTokens) return { kept: [], gap: items.length > 0 };
  const keep = new Set<number>([0]);
  let used = cost(items[0] as CtxItem);
  for (let i = items.length - 1; i > 0; i--) {
    const c = cost(items[i] as CtxItem);
    if (used + c > budgetTokens) break;
    keep.add(i);
    used += c;
  }
  return { kept: items.filter((_, i) => keep.has(i)), gap: keep.size < items.length };
}

const joinText = (items: { text: string }[]) => items.map((i) => i.text).join(" ");

/**
 * Background for a step, built only from summaries that already exist, in priority order:
 * (1) Abridged sentences of earlier calls of the same passage (none here: a passage is one call),
 * (2) Digests of the chapter's earlier passages, (3) the previous chapter's Digests in full,
 * (4) the Essences of all earlier chapters. Trims the lowest-priority group first.
 */
export function buildCarriedContext(
  dir: string,
  plan: Plan,
  bookTitle: string,
  chapterIndex: number,
  passageIndex: number | null,
): { text: string; ids: string[]; tokens: number } {
  const ch = plan.chapters[chapterIndex] as PlanChapter;
  const passage = passageIndex === null ? undefined : ch.passages[passageIndex];
  const header = [
    `Book: ${bookTitle}`,
    `Chapter: ${ch.title}`,
    ...(passage?.sectionTitle ? [`Section: ${passage.sectionTitle}`] : []),
  ].join("\n");
  let remaining = Math.max(0, CARRIED_CONTEXT_BUDGET - estimateTokens(countWords(header)));

  const g2: CtxItem[] = [];
  if (passageIndex !== null) {
    for (const p of ch.passages.slice(0, passageIndex)) {
      const d = loadRecord(dir, digestStepId(p.id));
      if (d) g2.push({ text: `Earlier in this chapter${p.sectionTitle ? ` (${p.sectionTitle})` : ""}: ${joinText(d.items)}`, ids: d.items.map((i) => i.id) });
    }
  }

  const prev = [...plan.chapters.slice(0, chapterIndex)].reverse().find((c) => !c.skippable && c.passages.length);
  const g3: CtxItem[] = [];
  if (prev) {
    for (const p of prev.passages) {
      const d = loadRecord(dir, digestStepId(p.id));
      if (d) g3.push({ text: `Previous chapter "${prev.title}"${p.sectionTitle ? `, ${p.sectionTitle}` : ""}: ${joinText(d.items)}`, ids: d.items.map((i) => i.id) });
    }
  }

  const g4: CtxItem[] = [];
  for (const c of plan.chapters.slice(0, chapterIndex)) {
    if (c.skippable) continue;
    const e = loadRecord(dir, essenceStepId(c.id));
    if (e) g4.push({ text: `Chapter "${c.title}": ${joinText(e.items)}`, ids: e.items.map((i) => i.id) });
  }

  const lines: string[] = [];
  const ids: string[] = [];
  const labels = ["Earlier passages of this chapter", "Previous chapter, Digests", "Earlier chapters, Essences"];
  [g2, g3, g4].forEach((group, gi) => {
    if (!group.length) return;
    const { kept, gap } = trimGroup(group, remaining);
    if (!kept.length) return;
    remaining -= kept.reduce((a, i) => a + estimateTokens(countWords(i.text)), 0);
    lines.push(`### ${labels[gi]}`);
    let prevIdx = -1;
    for (const it of kept) {
      const idx = group.indexOf(it);
      if (gap && prevIdx >= 0 && idx > prevIdx + 1) lines.push("[…]");
      lines.push(`- ${it.text}`);
      ids.push(...it.ids);
      prevIdx = idx;
    }
  });
  const text = [header, ...(lines.length ? ["", ...lines] : [])].join("\n");
  return { text, ids, tokens: estimateTokens(countWords(text)) };
}
