// The generation loop: `next` builds the prompt for the next step, `accept` checks the answer.
// Order is bottom-up, strictly in reading order: per passage Abridged then Digest, then the
// chapter's Essence, then the next chapter.
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { describeProblems, judgeAbridged, judgeParagraph, longerThanSource, missingNumbers, parseAnswer } from "./checks.mjs";
                                           
                                             
import { abridgedItems, allText, passageBlocks } from "./items.mjs";
                                                           
import { buildAbridged, buildDigest, buildEssence } from "./prompts.mjs";
                                                
import {
  abridgedStepId,
  chapterSummaries,
  digestStepId,
  essenceStepId,
  loadRecord,
  saveRecord,
} from "./records.mjs";
                                                            
                                              
                                           
import { appendJsonl, countWords, nowIso, readJson, splitSentences, writeJson, writeText } from "./util.mjs";

                         
              
                 
             
 

export function load(dir        )         {
  return { dir, book: readJson(join(dir, "book.json")), plan: readJson(join(dir, "plan.json")) };
}

                   
                 
                                           
                       
                              
                  
                     
                     
                                 
                         
                                                               
                                                                                                   
                                                              
                                                                                     
                                                     
                                                                                                          
 

const pendingFile = (dir        , stepId        ) => join(dir, "work", "pending", `${stepId}.json`);

function log(l        , type        , message        , extra                          = {})       {
  appendJsonl(join(l.dir, "log.jsonl"), {
    id: `log-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    bookId: l.book.id,
    at: nowIso(),
    type,
    message,
    ...extra,
  });
}

// ------------------------------------------------------------------ step planning

                   
                 
                                           
                              
 

function liveChapters(plan      )           {
  return plan.chapters.map((c, i) => (c.skippable || !c.passages.length ? -1 : i)).filter((i) => i >= 0);
}

function stepsOf(l        , chapterIndex        )            {
  const pc = l.plan.chapters[chapterIndex]               ;
  const ch = l.book.chapters.find((c) => c.id === pc.id) ;
  const out            = [];
  pc.passages.forEach((p, pi) => {
    if (!abridgedItems(ch, p, l.plan            ).items.length) return;
    out.push({ stepId: abridgedStepId(p.id), level: "abridged", passageIndex: pi });
    out.push({ stepId: digestStepId(p.id), level: "digest", passageIndex: pi });
  });
  if (out.length) out.push({ stepId: essenceStepId(pc.id), level: "essence", passageIndex: null });
  return out;
}

function chapterDone(l        , chapterIndex        )          {
  return stepsOf(l, chapterIndex).every((s) => !!loadRecord(l.dir, s.stepId));
}

export function assembleChapter(l        , chapterIndex        )       {
  const pc = l.plan.chapters[chapterIndex]               ;
  if (!stepsOf(l, chapterIndex).some((d) => loadRecord(l.dir, d.stepId))) return; // nothing generated yet
  const s = chapterSummaries(l.dir, pc);
  writeJson(join(l.dir, "summaries", `${pc.id}.json`), {
    chapterId: pc.id,
    status: chapterDone(l, chapterIndex) ? "done" : "generating",
    essence: s.essence,
    passages: s.passages.map((p) => ({ passageId: p.passageId, abridged: p.abridged, digest: p.digest })),
  });
}

// ------------------------------------------------------------------ next

export function next(dir        , onlyChapter         )                          {
  const l = load(dir);
  if (!l.plan.approvedAt) return { status: "error", message: "The plan has not been approved. Run `approve` after the plan review." };
  const live = liveChapters(l.plan);
  let target = -1;
  if (onlyChapter) {
    target = l.plan.chapters.findIndex((c) => c.id === onlyChapter);
    if (target < 0) return { status: "error", message: `No chapter ${onlyChapter}.` };
    if (!live.includes(target)) return { status: "chapter-done", chapterId: onlyChapter, note: "Skippable or empty chapter: nothing to generate." };
    const blocker = live.find((i) => i < target && !chapterDone(l, i));
    if (blocker !== undefined) return { status: "blocked", waitingFor: (l.plan.chapters[blocker]               ).id, note: "Chapters are generated strictly in reading order." };
  } else {
    target = live.find((i) => !chapterDone(l, i)) ?? -1;
    if (target < 0) return { status: "all-done" };
  }
  const pc = l.plan.chapters[target]               ;
  const ch = l.book.chapters.find((c) => c.id === pc.id) ;

  for (const def of stepsOf(l, target)) {
    if (loadRecord(dir, def.stepId)) continue;
    const pf = pendingFile(dir, def.stepId);
    if (existsSync(pf)) {
      const p = readJson(pf)           ;
      return stepInfo(p);
    }
    if (def.level === "abridged") {
      const passage = pc.passages[def.passageIndex          ]               ;
      const items = abridgedItems(ch, passage, l.plan            );
      if (!items.items.some((i) => i.mode === "model")) {
        // Everything is kept as is: no model call needed.
        finishAbridged(l, target, def, {}, {}, [], 1, {
          fingerprint: { rules: "", level: "" },
          inputs: [],
          originalIncluded: true,
          carried: { ids: [], tokens: 0 },
          sourceWords: 0,
        });
        continue;
      }
    }
    return startStep(l, target, def, 1);
  }
  assembleChapter(l, target);
  return { status: "chapter-done", chapterId: pc.id };
}

function stepInfo(p         )                          {
  return {
    status: "step",
    stepId: p.stepId,
    level: p.level,
    attempt: p.attempt,
    promptFile: p.promptFile,
    answerFile: p.answerFile,
    instruction: `Read ${p.promptFile}, follow it, and write the JSON answer to ${p.answerFile}. Then run: accept ${p.stepId}`,
  };
}

function startStep(l        , chapterIndex        , def         , attempt        , carry                   , notes           , onlyIds           )                          {
  const answerFile = join(l.dir, "work", "answers", `${def.stepId}.a${attempt}.json`);
  const promptFile = join(l.dir, "work", "prompts", `${def.stepId}.a${attempt}.md`);
  const common = { dir: l.dir, book: l.book, plan: l.plan, chapterIndex, passageIndex: def.passageIndex, answerFile, ...(notes ? { retryNotes: notes } : {}) };
  const built = def.level === "abridged" ? buildAbridged(common, onlyIds) : def.level === "digest" ? buildDigest(common) : buildEssence(common);
  writeText(promptFile, built.text);
  const { text: _t, labels, requestedIds, ...rest } = built                                     ;
  delete (rest                       ).items;
  const p          = {
    stepId: def.stepId,
    level: def.level,
    chapterIndex,
    passageIndex: def.passageIndex,
    attempt,
    promptFile,
    answerFile,
    labels,
    requestedIds,
    built: rest,
    ...carry,
  };
  writeJson(pendingFile(l.dir, def.stepId), p);
  return stepInfo(p);
}

// ------------------------------------------------------------------ accept

export function accept(dir        , stepId        )                          {
  const l = load(dir);
  const pf = pendingFile(dir, stepId);
  if (!existsSync(pf)) return { result: "error", message: `No pending step ${stepId}. Run \`next\` first.` };
  const p = readJson(pf)           ;
  if (!existsSync(p.answerFile)) return { result: "error", message: `The answer file does not exist yet: ${p.answerFile}` };
  let answer     ;
  try {
    answer = parseAnswer(readFileSync(p.answerFile, "utf8"));
  } catch (e) {
    answer = undefined;
  }
  return p.level === "abridged" ? acceptAbridged(l, p, answer) : acceptParagraph(l, p, answer);
}

function numbersSource(l        , p         , itemId         )         {
  const pc = l.plan.chapters[p.chapterIndex]               ;
  const ch = l.book.chapters.find((c) => c.id === pc.id) ;
  if (p.level === "essence") return allText(ch.blocks);
  const passage = pc.passages[p.passageIndex          ]               ;
  if (p.level === "digest") return allText(passageBlocks(ch, passage));
  const item = abridgedItems(ch, passage, l.plan            ).items.find((i) => i.id === itemId);
  return item ? allText(item.blocks) : "";
}

function acceptAbridged(l        , p         , answer     )                          {
  const settings = l.plan            ;
  const pc = l.plan.chapters[p.chapterIndex]               ;
  const ch = l.book.chapters.find((c) => c.id === pc.id) ;
  const passage = pc.passages[p.passageIndex          ]               ;
  const all = abridgedItems(ch, passage, settings).items;
  const byId = new Map(all.map((i) => [i.id, i]));
  const entries        = Array.isArray(answer?.items) ? answer.items : [];
  const given = new Map             ();
  for (const e of entries) if (e && typeof e.id === "string") given.set(e.id, e);
  const extras = [...given.keys()].filter((id) => !p.requestedIds.includes(id));

  const results                                                                                             = {};
  for (const id of p.requestedIds) {
    const item = byId.get(id) ;
    const e = given.get(id);
    const problems            = [];
    const text = typeof e?.text === "string" ? e.text.trim() : "";
    if (!text) {
      results[id] = { problems: [{ check: "missing", itemId: id, message: answer === undefined ? "the answer was not valid JSON" : "no text was given for this id" }] };
      continue;
    }
    const whyLonger = typeof e.why_longer === "string" && e.why_longer.trim() ? e.why_longer.trim() : undefined;
    const j = judgeAbridged(text, settings);
    const sourceWords = countWords(item.text);
    if (longerThanSource(j.words, sourceWords, settings.longerThanSourceMinWords)) {
      problems.push({ check: "longer-than-source", itemId: id, message: `the sentence (${j.words} words) is not shorter than its source (${sourceWords} words)` });
    }
    if (j.overTarget && !whyLonger) {
      problems.push({ check: "over-length", itemId: id, message: `over the length target (${j.words} words, ${j.sentences} sentence(s)) with no why_longer reason` });
    }
    const bad = missingNumbers(text, numbersSource(l, p, id));
    if (bad.length) problems.push({ check: "number", itemId: id, message: `the number(s) ${bad.join(", ")} do not appear in the source paragraph` });
    const r                                                                             = { text, problems, over: j.overTarget };
    if (whyLonger) r.whyLonger = whyLonger;
    results[id] = r;
  }

  if (extras.length) log(l, "check", `Ignored ${extras.length} id(s) the model was not asked for.`, { chapterId: pc.id, passageId: passage.id, details: { extras } });

  const failing = p.requestedIds.filter((id) => (results[id]                           ).problems.length);
  if (p.attempt === 1 && failing.length) {
    const good                                                       = {};
    for (const id of p.requestedIds) {
      const r = results[id]                                                              ;
      if (!r.problems.length && r.text) good[id] = r.whyLonger ? { text: r.text, whyLonger: r.whyLonger } : { text: r.text };
    }
    const first                                = {};
    for (const id of failing) first[id] = results[id]       ;
    const notes = failing.flatMap((id) => describeProblems((results[id]                           ).problems));
    log(l, "check", `Abridged check failed for ${failing.length} item(s); one redo.`, { chapterId: pc.id, passageId: passage.id, details: { problems: notes } });
    const def          = { stepId: p.stepId, level: "abridged", passageIndex: p.passageIndex };
    const info = startStep(l, p.chapterIndex, def, 2, { good, first }, notes, failing);
    return { result: "redo", stepId: p.stepId, problems: notes, ...info };
  }

  // Final: combine good (attempt 1), attempt 2 results, and fall back on the better of the two.
  const finalText                                                       = { ...(p.good ?? {}) };
  const failedChecks                           = {};
  let missingFinal           = [];
  for (const id of p.requestedIds) {
    if (finalText[id]) continue;
    const r2 = results[id]                                                              ;
    const r1 = p.first?.[id];
    let pick = r2;
    if (r1 && r1.text && (!r2.text || r1.problems.length < r2.problems.length)) pick = r1             ;
    if (pick.text) {
      finalText[id] = pick.whyLonger ? { text: pick.text, whyLonger: pick.whyLonger } : { text: pick.text };
      if (pick.problems.length) failedChecks[id] = describeProblems(pick.problems);
    } else missingFinal.push(id);
  }
  return finishAbridged(l, p.chapterIndex, { stepId: p.stepId, level: "abridged", passageIndex: p.passageIndex }, finalText, failedChecks, missingFinal, p.attempt, p.built, results, p);
}

function finishAbridged(
  l        ,
  chapterIndex        ,
  def         ,
  finalText                                                      ,
  failedChecks                          ,
  missing          ,
  attempts        ,
  built                  ,
  results                                     ,
  p          ,
)                          {
  const settings = l.plan            ;
  const pc = l.plan.chapters[chapterIndex]               ;
  const ch = l.book.chapters.find((c) => c.id === pc.id) ;
  const passage = pc.passages[def.passageIndex          ]               ;
  const { items: src, dropped } = abridgedItems(ch, passage, settings);
  const items                = [];
  let words = 0;
  let sentences = 0;
  for (const it of src) {
    const ft = finalText[it.id];
    let s             ;
    if (it.mode === "verbatim") {
      s = { id: `a:${it.id}`, text: it.text, trace: { refs: [it.id], fallback: false }, covers: it.id, verbatim: true };
    } else if (ft) {
      s = { id: `a:${it.id}`, text: ft.text, trace: { refs: [it.id], fallback: false }, covers: it.id };
      if (ft.whyLonger) s.whyLonger = ft.whyLonger;
      if (failedChecks[it.id]) s.checkFailed = failedChecks[it.id]            ;
    } else {
      s = { id: `a:${it.id}`, text: "(not summarized: see the Original)", trace: { refs: [it.id], fallback: false }, covers: it.id, notSummarized: true };
    }
    words += countWords(s.text);
    sentences += splitSentences(s.text).length;
    items.push(s);
  }
  const rec             = {
    stepId: def.stepId,
    level: "abridged",
    chapterId: pc.id,
    passageId: passage.id,
    items,
    attempts,
    fingerprint: built.fingerprint,
    inputs: built.inputs,
    originalIncluded: true,
    carriedContext: built.carried.ids,
    carriedContextTokens: built.carried.tokens,
    counts: { words, sentences, sourceWords: src.reduce((a, i) => a + countWords(i.text), 0) },
    doneAt: nowIso(),
  };
  saveRecord(l.dir, rec);
  const where = { chapterId: pc.id, passageId: passage.id };
  for (const d of dropped) log(l, "dropped-content", `${d.type} block ${d.id} left out of Abridged (${d.reason}).`, { ...where, itemId: d.id });
  log(l, "inputs-read", `Abridged read ${built.inputs.length} paragraph item(s) of the passage.`, { ...where, details: { inputs: built.inputs } });
  log(l, "carried-context", `Carried context: ${built.carried.ids.length} item(s), ~${built.carried.tokens} tokens.`, { ...where, details: { ids: built.carried.ids, tokens: built.carried.tokens } });
  log(l, "counts", `Abridged: ${items.length} item(s), ${words} words, ${sentences} sentences (source ${rec.counts.sourceWords} words).`, { ...where, details: { items: items.length, words, sentences, sourceWords: rec.counts.sourceWords } });
  if (attempts > 1) log(l, "regeneration", `Abridged was redone once (${p ? Object.keys(p.first ?? {}).length : 0} item(s)).`, where);
  for (const [id, f] of Object.entries(failedChecks)) log(l, "check", `Check failed after the redo, kept the better version: ${f.join("; ")}`, { ...where, itemId: id, details: { problems: f, status: "check failed" } });
  for (const id of missing) log(l, "check", `Item still missing after the redo: placeholder written.`, { ...where, itemId: id, details: { status: "check failed" } });
  for (const it of items) if (it.whyLonger) log(l, "longer-by-choice", `Longer by choice: ${it.whyLonger}`, { ...where, itemId: it.id });
  void results;
  try {
    unlinkSync(pendingFile(l.dir, def.stepId));
  } catch {}
  assembleChapter(l, chapterIndex);
  return { result: "accepted", stepId: def.stepId, items: items.length, redone: attempts > 1, checkFailed: Object.keys(failedChecks).length + missing.length, nextHint: "Run `next` again." };
}

// ------------------------------------------------------------------ Digest and Essence

function acceptParagraph(l        , p         , answer     )                          {
  const settings = l.plan            ;
  const level = p.level                        ;
  const pc = l.plan.chapters[p.chapterIndex]               ;
  const problems            = [];
  const raw        = Array.isArray(answer?.sentences) ? answer.sentences : [];
  const sentences = raw
    .filter((s) => s && typeof s.text === "string" && s.text.trim())
    .map((s) => ({ text: String(s.text).trim(), from: Array.isArray(s.from) ? s.from.map(String) : [] }));
  const whyLonger = typeof answer?.why_longer === "string" && answer.why_longer.trim() ? answer.why_longer.trim() : undefined;
  if (!sentences.length) {
    problems.push({ check: answer === undefined ? "bad-answer" : "empty", message: answer === undefined ? "the answer was not valid JSON in the required shape" : "no sentences were given" });
  } else {
    const j = judgeParagraph(level, sentences.map((s) => s.text), settings);
    if (j.overTarget && !whyLonger) problems.push({ check: "over-length", message: `${j.sentences} sentences is over the length target, with no why_longer reason` });
    if (longerThanSource(j.words, p.built.sourceWords, settings.longerThanSourceMinWords)) {
      problems.push({ check: "longer-than-source", message: `the summary (${j.words} words) is not shorter than the ${level === "digest" ? "Abridged sentences" : "Digests"} it is built from (${p.built.sourceWords} words)` });
    }
    const src = numbersSource(l, p);
    for (const s of sentences) {
      const bad = missingNumbers(s.text, src);
      if (bad.length) problems.push({ check: "number", message: `the number(s) ${bad.join(", ")} in "${s.text.slice(0, 50)}…" do not appear in the original text` });
    }
  }

  if (p.attempt === 1 && problems.length) {
    const notes = describeProblems(problems);
    log(l, "check", `${level} check failed; one redo.`, { chapterId: pc.id, ...(p.passageIndex !== null ? { passageId: (pc.passages[p.passageIndex]               ).id } : {}), details: { problems: notes } });
    const def          = { stepId: p.stepId, level, passageIndex: p.passageIndex };
    const whole                                     = { sentences, problems };
    if (whyLonger) whole.whyLonger = whyLonger;
    const info = startStep(l, p.chapterIndex, def, 2, { firstWhole: whole }, notes);
    return { result: "redo", stepId: p.stepId, problems: notes, ...info };
  }

  let useSentences = sentences;
  let useWhy = whyLonger;
  let useProblems = problems;
  if (p.firstWhole && (problems.length > p.firstWhole.problems.length || !sentences.length) && p.firstWhole.sentences.length) {
    useSentences = p.firstWhole.sentences;
    useWhy = p.firstWhole.whyLonger;
    useProblems = p.firstWhole.problems;
  }
  if (!useSentences.length) {
    // Nothing usable twice in a row: a placeholder, so the chapter is never held back.
    useSentences = [{ text: "(not summarized: see the Original)", from: [] }];
  }

  // Trace mapping, with fallback to the whole passage (Digest) or the whole chapter (Essence).
  const labelIds = p.labels;
  const fallbackRefs = level === "digest" ? Object.values(labelIds) : [...new Set(Object.values(labelIds))];
  const used = new Set        ();
  const traceNotes           = [];
  const idPrefix = level === "digest" ? `d:${pc.passages[p.passageIndex          ] .id}` : `e:${pc.id}`;
  const items                = useSentences.map((s, i) => {
    const valid = s.from.filter((lab) => labelIds[lab] !== undefined);
    const refs = [...new Set(valid.map((lab) => labelIds[lab]          ))];
    refs.forEach((r) => used.add(r));
    const fb = refs.length === 0;
    if (fb && s.text !== "(not summarized: see the Original)") traceNotes.push(`sentence ${i + 1}: ${s.from.length ? "invalid labels " + s.from.join(",") : "no labels"}`);
    const it              = { id: `${idPrefix}:${i + 1}`, text: s.text, trace: { refs: fb ? fallbackRefs : refs, fallback: fb } };
    if (useWhy) it.whyLonger = useWhy;
    if (useProblems.length) it.checkFailed = describeProblems(useProblems);
    return it;
  });
  const words = items.reduce((a, i) => a + countWords(i.text), 0);
  const sentenceCount = items.reduce((a, i) => a + splitSentences(i.text).length, 0);
  const rec             = {
    stepId: p.stepId,
    level,
    chapterId: pc.id,
    items,
    attempts: p.attempt,
    fingerprint: p.built.fingerprint,
    inputs: p.built.inputs,
    originalIncluded: p.built.originalIncluded,
    carriedContext: p.built.carried.ids,
    carriedContextTokens: p.built.carried.tokens,
    counts: { words, sentences: sentenceCount, sourceWords: p.built.sourceWords },
    doneAt: nowIso(),
  };
  if (p.passageIndex !== null) rec.passageId = (pc.passages[p.passageIndex]               ).id;
  saveRecord(l.dir, rec);
  const where                          = { chapterId: pc.id, ...(rec.passageId ? { passageId: rec.passageId } : {}) };
  log(l, "inputs-read", `${level} read ${p.built.inputs.length} item(s)${p.built.originalIncluded ? " plus the original text" : " (original text not included)"}.`, { ...where, details: { inputs: p.built.inputs, originalIncluded: p.built.originalIncluded } });
  log(l, "carried-context", `Carried context: ${p.built.carried.ids.length} item(s), ~${p.built.carried.tokens} tokens.`, { ...where, details: { ids: p.built.carried.ids, tokens: p.built.carried.tokens } });
  log(l, "counts", `${level}: ${items.length} sentence(s), ${words} words (source ${p.built.sourceWords} words).`, { ...where, details: { sentences: sentenceCount, words, sourceWords: p.built.sourceWords } });
  if (p.attempt > 1) log(l, "regeneration", `${level} was redone once.`, where);
  if (useProblems.length) log(l, "check", `Check failed after the redo, kept the better version: ${describeProblems(useProblems).join("; ")}`, { ...where, details: { status: "check failed" } });
  if (useWhy) log(l, "longer-by-choice", `Longer by choice: ${useWhy}`, where);
  if (traceNotes.length) log(l, "trace-fallback", `Trace fell back to the whole ${level === "digest" ? "passage" : "chapter"}: ${traceNotes.join("; ")}`, where);
  const unused = [...new Set(Object.values(labelIds))].filter((id) => !used.has(id));
  if (unused.length) log(l, "coverage", `${unused.length} source item(s) no sentence draws on.`, { ...where, details: { unused } });
  try {
    unlinkSync(pendingFile(l.dir, p.stepId));
  } catch {}
  assembleChapter(l, p.chapterIndex);
  return { result: "accepted", stepId: p.stepId, sentences: items.length, redone: p.attempt > 1, checkFailed: useProblems.length, nextHint: "Run `next` again." };
}
