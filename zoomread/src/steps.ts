// The generation loop, one step per chapter: `next` writes the chapter's prompt, `accept` checks the
// answer and saves it. Chapters run strictly in reading order. The answer holds the Abridged of every
// passage, then the Digest of every passage, then the Essence; `accept` saves each part as its own
// record under work/steps/ and assembles summaries/cNN.json from them.
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { describeProblems, longerThanSource, measure, missingNumbers, parseAnswer } from "./checks.ts";
import type { Problem } from "./checks.ts";
import type { BookChapter, BookFile } from "./extract.ts";
import { abridgedItems, allText, passageBlocks } from "./items.ts";
import type { PlanChapter, PlanPassage } from "./items.ts";
import { buildChapter, chapterPassages } from "./prompts.ts";
import type { ChapterPrompt } from "./prompts.ts";
import {
  abridgedStepId,
  chapterStepId,
  chapterSummaries,
  digestStepId,
  essenceStepId,
  loadRecord,
  saveRecord,
} from "./records.ts";
import type { StepRecord, SummaryItem } from "./records.ts";
import { LONGER_THAN_SOURCE_MIN_WORDS } from "./settings.ts";
import type { Plan } from "./structure.ts";
import { appendJsonl, countWords, nowIso, readJson, splitSentences, writeJson, writeText } from "./util.ts";

export interface Loaded {
  dir: string;
  book: BookFile;
  plan: Plan;
}

export function load(dir: string): Loaded {
  return { dir, book: readJson(join(dir, "book.json")), plan: readJson(join(dir, "plan.json")) };
}

interface Pending {
  stepId: string;
  chapterIndex: number;
  attempt: number;
  promptFile: string;
  answerFile: string;
  passages: ChapterPrompt["passages"];
  fingerprint: ChapterPrompt["fingerprint"];
  carried: ChapterPrompt["carried"];
}

const PLACEHOLDER = "(not summarized: see the Original)";
const pendingFile = (dir: string, stepId: string) => join(dir, "work", "pending", `${stepId}.json`);

function log(l: Loaded, type: string, message: string, extra: Record<string, unknown> = {}): void {
  appendJsonl(join(l.dir, "log.jsonl"), {
    id: `log-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    bookId: l.book.id,
    at: nowIso(),
    type,
    message,
    ...extra,
  });
}

function chapterOf(l: Loaded, chapterIndex: number): { pc: PlanChapter; ch: BookChapter } {
  const pc = l.plan.chapters[chapterIndex] as PlanChapter;
  return { pc, ch: l.book.chapters.find((c) => c.id === pc.id)! };
}

function liveChapters(l: Loaded): number[] {
  return l.plan.chapters
    .map((c, i) => (c.skippable || !c.passages.length ? -1 : i))
    .filter((i) => i >= 0 && chapterPassages(chapterOf(l, i).ch, chapterOf(l, i).pc).length > 0);
}

/** The record ids a finished chapter has: Abridged and Digest per passage, then the Essence. */
function recordIds(l: Loaded, chapterIndex: number): string[] {
  const { pc, ch } = chapterOf(l, chapterIndex);
  const ps = chapterPassages(ch, pc);
  if (!ps.length) return [];
  return [...ps.flatMap((x) => [abridgedStepId(x.passage.id), digestStepId(x.passage.id)]), essenceStepId(pc.id)];
}

function chapterDone(l: Loaded, chapterIndex: number): boolean {
  return recordIds(l, chapterIndex).every((id) => !!loadRecord(l.dir, id));
}

export function assembleChapter(l: Loaded, chapterIndex: number): void {
  const pc = l.plan.chapters[chapterIndex] as PlanChapter;
  if (!recordIds(l, chapterIndex).some((id) => loadRecord(l.dir, id))) return; // nothing generated yet
  const s = chapterSummaries(l.dir, pc);
  writeJson(join(l.dir, "summaries", `${pc.id}.json`), {
    chapterId: pc.id,
    status: chapterDone(l, chapterIndex) ? "done" : "generating",
    essence: s.essence,
    passages: s.passages.map((p) => ({ passageId: p.passageId, abridged: p.abridged, digest: p.digest })),
  });
}

// ------------------------------------------------------------------ next

export function next(dir: string, onlyChapter?: string): Record<string, unknown> {
  const l = load(dir);
  if (!l.plan.approvedAt) return { status: "error", message: "The plan has not been approved. Run `approve` after the plan review." };
  const live = liveChapters(l);
  let target = -1;
  if (onlyChapter) {
    target = l.plan.chapters.findIndex((c) => c.id === onlyChapter);
    if (target < 0) return { status: "error", message: `No chapter ${onlyChapter}.` };
    if (!live.includes(target)) return { status: "chapter-done", chapterId: onlyChapter, note: "Skippable or empty chapter: nothing to generate." };
    const blocker = live.find((i) => i < target && !chapterDone(l, i));
    if (blocker !== undefined) return { status: "blocked", waitingFor: (l.plan.chapters[blocker] as PlanChapter).id, note: "Chapters are generated strictly in reading order." };
  } else {
    target = live.find((i) => !chapterDone(l, i)) ?? -1;
    if (target < 0) return { status: "all-done" };
  }
  const { pc } = chapterOf(l, target);
  if (chapterDone(l, target)) {
    assembleChapter(l, target);
    return { status: "chapter-done", chapterId: pc.id };
  }
  const stepId = chapterStepId(pc.id);
  const pf = pendingFile(dir, stepId);
  if (existsSync(pf)) return stepInfo(readJson(pf) as Pending);
  return startStep(l, target, 1);
}

function stepInfo(p: Pending): Record<string, unknown> {
  return {
    status: "step",
    stepId: p.stepId,
    attempt: p.attempt,
    promptFile: p.promptFile,
    answerFile: p.answerFile,
    instruction: `Read ${p.promptFile}, follow it, and write the JSON answer to ${p.answerFile}. Then run: accept ${p.stepId}`,
  };
}

function startStep(l: Loaded, chapterIndex: number, attempt: number): Record<string, unknown> {
  const { pc } = chapterOf(l, chapterIndex);
  const stepId = chapterStepId(pc.id);
  const answerFile = join(l.dir, "work", "answers", `${stepId}.a${attempt}.json`);
  const promptFile = join(l.dir, "work", "prompts", `${stepId}.a${attempt}.md`);
  const built = buildChapter({ dir: l.dir, book: l.book, plan: l.plan, chapterIndex, answerFile });
  writeText(promptFile, built.text);
  const p: Pending = { stepId, chapterIndex, attempt, promptFile, answerFile, passages: built.passages, fingerprint: built.fingerprint, carried: built.carried };
  writeJson(pendingFile(l.dir, stepId), p);
  return stepInfo(p);
}

// ------------------------------------------------------------------ accept

interface RawSentence {
  text: string;
  from: string[];
}

function sentencesOf(raw: unknown): RawSentence[] {
  const list: any[] = Array.isArray(raw) ? raw : [];
  return list
    .filter((s) => s && typeof s.text === "string" && s.text.trim())
    .map((s) => ({ text: String(s.text).trim(), from: Array.isArray(s.from) ? s.from.map(String) : [] }));
}

const bare = (id: string) => id.replace(/^a:/, "");

export function accept(dir: string, stepId: string): Record<string, unknown> {
  const l = load(dir);
  const pf = pendingFile(dir, stepId);
  if (!existsSync(pf)) return { result: "error", message: `No pending step ${stepId}. Run \`next\` first.` };
  const p = readJson(pf) as Pending;
  if (!existsSync(p.answerFile)) return { result: "error", message: `The answer file does not exist yet: ${p.answerFile}` };
  let answer: any;
  try {
    answer = parseAnswer(readFileSync(p.answerFile, "utf8"));
  } catch {
    answer = undefined;
  }
  if (!answer || typeof answer !== "object" || !Array.isArray(answer.abridged)) {
    return {
      result: "error",
      message: `The answer is not valid JSON in the required shape (an object with "abridged", "digest" and "essence"). Rewrite ${p.answerFile} and run accept again; this is not a redo.`,
    };
  }

  const { pc, ch } = chapterOf(l, p.chapterIndex);
  const common = {
    attempts: p.attempt,
    fingerprint: p.fingerprint,
    originalIncluded: true,
    carriedContext: p.carried.ids,
    carriedContextTokens: p.carried.tokens,
  };
  let failed = 0;
  const missing: string[] = [];

  // Abridged entries, by item id, from the whole chapter.
  const given = new Map<string, string>();
  for (const e of answer.abridged as any[]) {
    if (e && typeof e.id === "string" && typeof e.text === "string" && e.text.trim()) given.set(bare(e.id.trim()), e.text.trim());
  }
  const asked = new Set(p.passages.flatMap((x) => x.modelItems));
  const extras = [...given.keys()].filter((id) => !asked.has(id));
  if (extras.length) log(l, "check", `Ignored ${extras.length} Abridged id(s) the model was not asked for.`, { chapterId: pc.id, details: { extras } });

  const digestByPassage = new Map<string, RawSentence[]>();
  for (const d of Array.isArray(answer.digest) ? answer.digest : []) {
    if (d && typeof d.passage === "string") digestByPassage.set(d.passage.trim(), sentencesOf(d.sentences));
  }

  const essenceSources: string[] = [];
  for (const pp of p.passages) {
    const passage = pc.passages.find((x) => x.id === pp.id) as PlanPassage;
    const where = { chapterId: pc.id, passageId: passage.id };
    const { items: src, dropped } = abridgedItems(ch, passage);

    // ---- Abridged
    const items: SummaryItem[] = src.map((it) => {
      const id = `a:${it.id}`;
      if (it.mode === "verbatim") return { id, text: it.text, trace: { refs: [it.id], fallback: false }, covers: it.id, verbatim: true };
      const text = given.get(it.id);
      if (!text) {
        missing.push(it.id);
        return { id, text: PLACEHOLDER, trace: { refs: [it.id], fallback: false }, covers: it.id, notSummarized: true };
      }
      const s: SummaryItem = { id, text, trace: { refs: [it.id], fallback: false }, covers: it.id };
      const problems: Problem[] = [];
      const j = measure([text]);
      const sourceWords = countWords(it.text);
      if (longerThanSource(j.words, sourceWords, LONGER_THAN_SOURCE_MIN_WORDS)) {
        problems.push({ check: "longer-than-source", itemId: it.id, message: `the entry (${j.words} words) is not shorter than its source (${sourceWords} words)` });
      }
      const bad = missingNumbers(text, allText(it.blocks));
      if (bad.length) problems.push({ check: "number", itemId: it.id, message: `the number(s) ${bad.join(", ")} do not appear in the source paragraph` });
      if (problems.length) {
        s.checkFailed = describeProblems(problems);
        failed++;
        log(l, "check", `Check failed: ${s.checkFailed.join("; ")}`, { ...where, itemId: it.id, details: { problems: s.checkFailed, status: "check failed" } });
      }
      return s;
    });
    const aWords = items.reduce((a, i) => a + countWords(i.text), 0);
    saveRecord(l.dir, {
      stepId: abridgedStepId(passage.id),
      level: "abridged",
      chapterId: pc.id,
      passageId: passage.id,
      items,
      ...common,
      inputs: pp.modelItems,
      counts: { words: aWords, sentences: items.reduce((a, i) => a + splitSentences(i.text).length, 0), sourceWords: src.reduce((a, i) => a + countWords(i.text), 0) },
      doneAt: nowIso(),
    });
    for (const d of dropped) log(l, "dropped-content", `${d.type} block ${d.id} left out of Abridged (${d.reason}).`, { ...where, itemId: d.id });
    log(l, "counts", `Abridged: ${items.length} item(s), ${aWords} words.`, { ...where, details: { items: items.length, words: aWords } });

    // ---- Digest
    const refIds = new Set(items.map((i) => i.id));
    const sourceWords = items.filter((i) => !i.notSummarized).reduce((a, i) => a + countWords(i.text), 0);
    const rec = paragraphRecord(l, "digest", digestByPassage.get(passage.id) ?? [], {
      idPrefix: `d:${passage.id}`,
      mapRef: (lab) => (refIds.has(`a:${bare(lab)}`) ? `a:${bare(lab)}` : undefined),
      fallbackRefs: [...refIds],
      sourceWords,
      sourceName: "the passage's Abridged entries",
      numbersSource: allText(passageBlocks(ch, passage)),
      where,
    });
    if (rec.failed) failed++;
    if (rec.placeholder) missing.push(`digest ${passage.id}`);
    saveRecord(l.dir, { stepId: digestStepId(passage.id), level: "digest", chapterId: pc.id, passageId: passage.id, items: rec.items, ...common, inputs: [...refIds], counts: rec.counts, doneAt: nowIso() });
    essenceSources.push(...rec.items.map((i) => i.text));
  }

  // ---- Essence
  const passageIds = new Set(p.passages.map((x) => x.id));
  const where = { chapterId: pc.id };
  const rec = paragraphRecord(l, "essence", sentencesOf(answer.essence), {
    idPrefix: `e:${pc.id}`,
    mapRef: (lab) => (passageIds.has(lab) ? lab : undefined),
    fallbackRefs: [...passageIds],
    sourceWords: essenceSources.reduce((a, t) => a + countWords(t), 0),
    sourceName: "the Digests",
    numbersSource: allText(ch.blocks),
    where,
  });
  if (rec.failed) failed++;
  if (rec.placeholder) missing.push("essence");
  saveRecord(l.dir, { stepId: essenceStepId(pc.id), level: "essence", chapterId: pc.id, items: rec.items, ...common, inputs: [...passageIds], counts: rec.counts, doneAt: nowIso() });

  log(l, "inputs-read", `Chapter step read ${p.passages.length} passage(s) of the Original.`, { ...where, details: { passages: [...passageIds] } });
  log(l, "carried-context", `Carried context: ${p.carried.ids.length} item(s), ~${p.carried.tokens} tokens.`, { ...where, details: { ids: p.carried.ids, tokens: p.carried.tokens } });
  for (const id of missing) log(l, "check", `Missing from the answer: placeholder written for ${id}.`, { ...where, details: { status: "check failed" } });
  try {
    unlinkSync(pendingFile(l.dir, p.stepId));
  } catch {}
  assembleChapter(l, p.chapterIndex);
  return { result: "accepted", stepId: p.stepId, passages: p.passages.length, checkFailed: failed, missing: missing.length, nextHint: "Run `next` again." };
}

/** Digest or Essence: sentences with traces, the checks, and a placeholder when nothing was given. */
function paragraphRecord(
  l: Loaded,
  level: "digest" | "essence",
  given: RawSentence[],
  o: {
    idPrefix: string;
    mapRef: (label: string) => string | undefined;
    fallbackRefs: string[];
    sourceWords: number;
    sourceName: string;
    numbersSource: string;
    where: Record<string, unknown>;
  },
): { items: SummaryItem[]; counts: StepRecord["counts"]; failed: boolean; placeholder: boolean } {
  const placeholder = !given.length;
  const sentences = placeholder ? [{ text: PLACEHOLDER, from: [] }] : given;
  const problems: Problem[] = [];
  if (!placeholder) {
    const j = measure(sentences.map((s) => s.text));
    if (longerThanSource(j.words, o.sourceWords, LONGER_THAN_SOURCE_MIN_WORDS)) {
      problems.push({ check: "longer-than-source", message: `the ${level} (${j.words} words) is not shorter than ${o.sourceName} (${o.sourceWords} words)` });
    }
    for (const s of sentences) {
      const bad = missingNumbers(s.text, o.numbersSource);
      if (bad.length) problems.push({ check: "number", message: `the number(s) ${bad.join(", ")} in "${s.text.slice(0, 50)}…" do not appear in the original text` });
    }
  }
  const used = new Set<string>();
  const traceNotes: string[] = [];
  const items: SummaryItem[] = sentences.map((s, i) => {
    const refs = [...new Set(s.from.map(o.mapRef).filter((r): r is string => r !== undefined))];
    refs.forEach((r) => used.add(r));
    const fb = refs.length === 0;
    if (fb && !placeholder) traceNotes.push(`sentence ${i + 1}: ${s.from.length ? "invalid labels " + s.from.join(",") : "no labels"}`);
    const it: SummaryItem = { id: `${o.idPrefix}:${i + 1}`, text: s.text, trace: { refs: fb ? o.fallbackRefs : refs, fallback: fb } };
    if (problems.length) it.checkFailed = describeProblems(problems);
    return it;
  });
  const words = items.reduce((a, i) => a + countWords(i.text), 0);
  const counts = { words, sentences: items.reduce((a, i) => a + splitSentences(i.text).length, 0), sourceWords: o.sourceWords };
  log(l, "counts", `${level}: ${items.length} sentence(s), ${words} words (source ${o.sourceWords} words).`, { ...o.where, details: counts });
  if (problems.length) log(l, "check", `Check failed: ${describeProblems(problems).join("; ")}`, { ...o.where, details: { level, problems: describeProblems(problems), status: "check failed" } });
  if (traceNotes.length) log(l, "trace-fallback", `Trace fell back to the whole ${level === "digest" ? "passage" : "chapter"}: ${traceNotes.join("; ")}`, o.where);
  const unused = o.fallbackRefs.filter((id) => !used.has(id));
  if (!placeholder && unused.length) log(l, "coverage", `${unused.length} source item(s) no ${level} sentence draws on.`, { ...o.where, details: { unused } });
  return { items, counts, failed: problems.length > 0, placeholder };
}
