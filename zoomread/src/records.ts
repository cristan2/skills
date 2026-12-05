// Accepted step results on disk, and the carried context built from them.
import { existsSync } from "node:fs";
import { join } from "node:path";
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
/** The one step per chapter: its prompt, answer and pending file use this id. */
export const chapterStepId = (chapterId: string) => `${chapterId}.chapter`;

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

const joinText = (items: { text: string }[]) => items.map((i) => i.text).join(" ");

/**
 * Background for a chapter, untrimmed, built only from summaries that already exist:
 * the Essences of all earlier chapters, then the previous chapter's Digests.
 */
export function buildCarriedContext(
  dir: string,
  plan: Plan,
  bookTitle: string,
  chapterIndex: number,
): { text: string; ids: string[]; tokens: number } {
  const ch = plan.chapters[chapterIndex] as PlanChapter;
  const lines: string[] = [`Book: ${bookTitle}`, `Chapter: ${ch.title}`];
  const ids: string[] = [];
  const earlier = plan.chapters.slice(0, chapterIndex).filter((c) => !c.skippable && c.passages.length);

  const essences: string[] = [];
  for (const c of earlier) {
    const e = loadRecord(dir, essenceStepId(c.id));
    if (!e) continue;
    essences.push(`- Chapter "${c.title}": ${joinText(e.items)}`);
    ids.push(...e.items.map((i) => i.id));
  }
  if (essences.length) lines.push("", "### Earlier chapters, Essences", ...essences);

  const prev = earlier[earlier.length - 1];
  const digests: string[] = [];
  if (prev) {
    for (const p of prev.passages) {
      const d = loadRecord(dir, digestStepId(p.id));
      if (!d) continue;
      digests.push(`- ${p.sectionTitle ? `${p.sectionTitle}: ` : ""}${joinText(d.items)}`);
      ids.push(...d.items.map((i) => i.id));
    }
  }
  if (digests.length) lines.push("", `### Previous chapter "${(prev as PlanChapter).title}", Digests`, ...digests);

  const text = lines.join("\n");
  return { text, ids, tokens: estimateTokens(countWords(text)) };
}
