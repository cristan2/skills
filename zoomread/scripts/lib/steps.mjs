// The generation loop, one step per chapter: `next` writes the chapter's prompt, `accept` checks the
// answer and saves it. Chapters run strictly in reading order. The answer holds the Abridged of every
// passage, then the Digest of every passage, then the Essence; `accept` saves each part as its own
// record under work/steps/ and assembles summaries/cNN.json from them.
//
// Checks run on the whole chapter answer. If any part fails, there is one redo that asks only for
// the failed parts, with the reasons. Then each part keeps the better of its two versions, and a part
// still failing is logged as "check failed". Invalid trace labels fall back with no redo.
import { existsSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { describeProblems, longerThanSource, measure, missingNumbers, parseAnswer } from "./checks.mjs";
                                           
                                                          
import { abridgedItems, allText, passageBlocks } from "./items.mjs";
                                                                         
import { buildChapter, buildOverview, chapterPassages } from "./prompts.mjs";
                                                        
import {
  abridgedStepId,
  chapterStepId,
  chapterSummaries,
  digestStepId,
  essenceStepId,
  loadRecord,
  saveRecord,
} from "./records.mjs";
                                                            
import { LONGER_THAN_SOURCE_MIN_WORDS } from "./settings.mjs";
                                           
import { appendJsonl, countWords, nowIso, readJson, splitSentences, writeJson, writeText } from "./util.mjs";

                         
              
                 
             
 

export function load(dir        )         {
  return { dir, book: readJson(join(dir, "book.json")), plan: readJson(join(dir, "plan.json")) };
}

                       
               
                 
 

/** A chapter answer, parsed. Parts are keyed: `a:<item id>`, `d:<passage id>`, `e`. */
                 
                                   
                                        
                          
 

                   
                 
                       
                  
                     
                     
                                      
                                            
                                    
                                                                                       
                                                                                  
 

const PLACEHOLDER = "(not summarized: see the Original)";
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

function chapterOf(l        , chapterIndex        )                                       {
  const pc = l.plan.chapters[chapterIndex]               ;
  return { pc, ch: l.book.chapters.find((c) => c.id === pc.id)  };
}

function liveChapters(l        )           {
  return l.plan.chapters
    .map((c, i) => (c.skippable || !c.passages.length ? -1 : i))
    .filter((i) => i >= 0 && chapterPassages(chapterOf(l, i).ch, chapterOf(l, i).pc).length > 0);
}

/** The record ids a finished chapter has: Abridged and Digest per passage, then the Essence. */
function recordIds(l        , chapterIndex        )           {
  const { pc, ch } = chapterOf(l, chapterIndex);
  const ps = chapterPassages(ch, pc);
  if (!ps.length) return [];
  return [...ps.flatMap((x) => [abridgedStepId(x.passage.id), digestStepId(x.passage.id)]), essenceStepId(pc.id)];
}

function chapterDone(l        , chapterIndex        )          {
  return recordIds(l, chapterIndex).every((id) => !!loadRecord(l.dir, id));
}

export function assembleChapter(l        , chapterIndex        )       {
  const pc = l.plan.chapters[chapterIndex]               ;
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

export function next(dir        , onlyChapter         )                          {
  const l = load(dir);
  if (!l.plan.approvedAt) return { status: "error", message: "The plan has not been approved. Run `approve` after the plan review." };
  const live = liveChapters(l);
  let target = -1;
  if (onlyChapter) {
    target = l.plan.chapters.findIndex((c) => c.id === onlyChapter);
    if (target < 0) return { status: "error", message: `No chapter ${onlyChapter}.` };
    if (!live.includes(target)) return { status: "chapter-done", chapterId: onlyChapter, note: "Skippable or empty chapter: nothing to generate." };
    const blocker = live.find((i) => i < target && !chapterDone(l, i));
    if (blocker !== undefined) return { status: "blocked", waitingFor: (l.plan.chapters[blocker]               ).id, note: "Chapters are generated strictly in reading order." };
  } else {
    target = live.find((i) => !chapterDone(l, i)) ?? -1;
    if (target < 0) return nextOverview(l, live);
  }
  const { pc } = chapterOf(l, target);
  if (chapterDone(l, target)) {
    assembleChapter(l, target);
    return { status: "chapter-done", chapterId: pc.id };
  }
  const stepId = chapterStepId(pc.id);
  const pf = pendingFile(dir, stepId);
  if (existsSync(pf)) return stepInfo(readJson(pf)           );
  return startStep(l, target, 1);
}

function stepInfo(p                                                                   )                          {
  return {
    status: "step",
    stepId: p.stepId,
    attempt: p.attempt,
    promptFile: p.promptFile,
    answerFile: p.answerFile,
    instruction: `Read ${p.promptFile}, follow it, and write the JSON answer to ${p.answerFile}. Then run: accept ${p.stepId}`,
  };
}

function startStep(l        , chapterIndex        , attempt        , first                   , redo       )                          {
  const { pc } = chapterOf(l, chapterIndex);
  const stepId = chapterStepId(pc.id);
  const answerFile = join(l.dir, "work", "answers", `${stepId}.a${attempt}.json`);
  const promptFile = join(l.dir, "work", "prompts", `${stepId}.a${attempt}.md`);
  const built = buildChapter({ dir: l.dir, book: l.book, plan: l.plan, chapterIndex, answerFile, ...(redo ? { redo } : {}) });
  writeText(promptFile, built.text);
  const p          = { stepId, chapterIndex, attempt, promptFile, answerFile, passages: built.passages, fingerprint: built.fingerprint, carried: built.carried };
  if (first) p.first = first;
  writeJson(pendingFile(l.dir, stepId), p);
  return stepInfo(p);
}

// ------------------------------------------------------------------ parsing and checks

function sentencesOf(raw         )                {
  const list        = Array.isArray(raw) ? raw : [];
  return list
    .filter((s) => s && typeof s.text === "string" && s.text.trim())
    .map((s) => ({ text: String(s.text).trim(), from: Array.isArray(s.from) ? s.from.map(String) : [] }));
}

const bare = (id        ) => id.replace(/^a:/, "");

/** Reads an answer into parts. Ids not asked for come back as `extras`. */
function parseParts(answer     , p         )                                     {
  const asked = new Set(p.passages.flatMap((x) => x.modelItems));
  const parts        = { abridged: {}, digest: {} };
  const extras           = [];
  for (const e of Array.isArray(answer.abridged) ? answer.abridged : []) {
    if (!e || typeof e.id !== "string" || typeof e.text !== "string" || !e.text.trim()) continue;
    const id = bare(e.id.trim());
    if (asked.has(id)) parts.abridged[id] = e.text.trim();
    else extras.push(id);
  }
  for (const d of Array.isArray(answer.digest) ? answer.digest : []) {
    if (!d || typeof d.passage !== "string") continue;
    const s = sentencesOf(d.sentences);
    if (s.length) parts.digest[d.passage.trim()] = s;
  }
  const e = sentencesOf(answer.essence);
  if (e.length) parts.essence = e;
  return { parts, extras };
}

                       
                  
                  
                                                                                                                    
 

function viewOf(l        , p         )              {
  const { pc, ch } = chapterOf(l, p.chapterIndex);
  return {
    pc,
    ch,
    passages: p.passages.map((pp) => {
      const passage = pc.passages.find((x) => x.id === pp.id)               ;
      const r = abridgedItems(ch, passage);
      return { passage, items: r.items, dropped: r.dropped };
    }),
  };
}

const words = (texts          ) => texts.reduce((a, t) => a + countWords(t), 0);

/** The Abridged text of a passage as the Digest reads it: kept items plus the entries given. */
function abridgedTexts(v                                 , parts       )           {
  return v.items.map((i) => (i.mode === "verbatim" ? i.text : parts.abridged[i.id])).filter((t)              => !!t);
}

/** Every check that can trigger the redo, per part. A part with no problems is absent. */
function checkParts(v             , parts       )                            {
  const out                            = {};
  const add = (key        , pr         ) => (out[key] ??= []).push(pr);
  const digestTexts           = [];
  for (const x of v.passages) {
    for (const it of x.items) {
      if (it.mode !== "model") continue;
      const key = `a:${it.id}`;
      const text = parts.abridged[it.id];
      if (!text) {
        add(key, { check: "missing", itemId: it.id, message: "no Abridged entry was given for this item" });
        continue;
      }
      const w = measure([text]).words;
      const src = countWords(it.text);
      if (longerThanSource(w, src, LONGER_THAN_SOURCE_MIN_WORDS)) add(key, { check: "longer-than-source", itemId: it.id, message: `the entry (${w} words) is not shorter than its source (${src} words)` });
      const bad = missingNumbers(text, allText(it.blocks));
      if (bad.length) add(key, { check: "number", itemId: it.id, message: `the number(s) ${bad.join(", ")} do not appear in the source paragraph` });
    }
    const key = `d:${x.passage.id}`;
    const sentences = parts.digest[x.passage.id];
    if (!sentences) {
      add(key, { check: "missing", message: `no Digest was given for passage ${x.passage.id}` });
      continue;
    }
    const texts = sentences.map((s) => s.text);
    digestTexts.push(...texts);
    const w = measure(texts).words;
    const src = words(abridgedTexts(x, parts));
    if (longerThanSource(w, src, LONGER_THAN_SOURCE_MIN_WORDS)) add(key, { check: "longer-than-source", message: `the Digest of ${x.passage.id} (${w} words) is not shorter than the passage's Abridged entries (${src} words)` });
    const original = allText(passageBlocks(v.ch, x.passage));
    for (const t of texts) {
      const bad = missingNumbers(t, original);
      if (bad.length) add(key, { check: "number", message: `the Digest of ${x.passage.id}: the number(s) ${bad.join(", ")} in "${t.slice(0, 50)}…" do not appear in the passage` });
    }
  }
  if (!parts.essence) add("e", { check: "missing", message: "no Essence was given" });
  else {
    const texts = parts.essence.map((s) => s.text);
    const w = measure(texts).words;
    const src = words(digestTexts);
    if (longerThanSource(w, src, LONGER_THAN_SOURCE_MIN_WORDS)) add("e", { check: "longer-than-source", message: `the Essence (${w} words) is not shorter than the Digests (${src} words)` });
    const original = allText(v.ch.blocks);
    for (const t of texts) {
      const bad = missingNumbers(t, original);
      if (bad.length) add("e", { check: "number", message: `the Essence: the number(s) ${bad.join(", ")} in "${t.slice(0, 50)}…" do not appear in the chapter` });
    }
  }
  return out;
}

const getPart = (parts       , key        )          =>
  key === "e" ? parts.essence : key.startsWith("a:") ? parts.abridged[key.slice(2)] : parts.digest[key.slice(2)];

function setPart(parts       , key        , value         )       {
  if (key === "e") {
    if (value) parts.essence = value                 ;
    else delete parts.essence;
  } else if (key.startsWith("a:")) {
    if (value) parts.abridged[key.slice(2)] = value          ;
    else delete parts.abridged[key.slice(2)];
  } else if (value) parts.digest[key.slice(2)] = value                 ;
  else delete parts.digest[key.slice(2)];
}

/** How bad a part's problems are: missing outweighs any number of other problems. */
const badness = (problems                                            ) =>
  (problems ?? []).reduce((a        , pr                            ) => a + (typeof pr === "string" ? (pr.startsWith("missing:") ? 1000 : 1) : pr.check === "missing" ? 1000 : 1), 0);

const tag = (problems           ) => problems.map((pr) => `${pr.check}: ${pr.message}`);

function partName(key        )         {
  return key === "e" ? "the Essence" : key.startsWith("a:") ? `Abridged ${key.slice(2)}` : `the Digest of ${key.slice(2)}`;
}

// ------------------------------------------------------------------ accept

export function accept(dir        , stepId        )                          {
  const l = load(dir);
  if (stepId === OVERVIEW) return acceptOverview(l);
  const pf = pendingFile(dir, stepId);
  if (!existsSync(pf)) return { result: "error", message: `No pending step ${stepId}. Run \`next\` first.` };
  const p = readJson(pf)           ;
  if (!existsSync(p.answerFile)) return { result: "error", message: `The answer file does not exist yet: ${p.answerFile}` };
  let answer     ;
  try {
    answer = parseAnswer(readFileSync(p.answerFile, "utf8"));
  } catch {
    answer = undefined;
  }
  if (!answer || typeof answer !== "object" || Array.isArray(answer) || (!p.first && !Array.isArray(answer.abridged))) {
    return {
      result: "error",
      message: `The answer is not valid JSON in the required shape (an object with "abridged", "digest" and "essence"). Rewrite ${p.answerFile} and run accept again; this is not a redo.`,
    };
  }
  const v = viewOf(l, p);
  const { parts, extras } = parseParts(answer, p);
  if (extras.length) log(l, "check", `Ignored ${extras.length} Abridged id(s) the model was not asked for.`, { chapterId: v.pc.id, details: { extras } });

  if (!p.first) {
    const problems = checkParts(v, parts);
    const failing = Object.keys(problems);
    if (!failing.length) return finish(l, p, v, parts, 1);
    // Abridged problems already name their item id; the others get the part's name.
    const notes = failing.flatMap((k) => describeProblems(problems[k]             ).map((n) => (k.startsWith("a:") ? `Abridged ${n}` : n)));
    log(l, "check", `Chapter check failed for ${failing.length} part(s); one redo.`, { chapterId: v.pc.id, details: { problems: notes } });
    const info = startStep(
      l,
      p.chapterIndex,
      2,
      { parts, problems: Object.fromEntries(failing.map((k) => [k, tag(problems[k]             )])), failing },
      { notes, firstAnswer: JSON.stringify(answer, null, 1), parts: failing.map(partName) },
    );
    return { result: "redo", stepId: p.stepId, failing: failing.length, problems: notes, ...info };
  }

  // The redo: each failed part keeps the better of its two versions.
  const merged        = structuredClone(p.first.parts);
  for (const k of p.first.failing) {
    const second = getPart(parts, k);
    if (second) setPart(merged, k, second);
  }
  const second = checkParts(v, merged);
  const final        = structuredClone(merged);
  for (const k of p.first.failing) {
    if (!getPart(parts, k) || badness(second[k]) > badness(p.first.problems[k])) setPart(final, k, getPart(p.first.parts, k));
  }
  log(l, "regeneration", `Chapter redone once for ${p.first.failing.length} part(s).`, { chapterId: v.pc.id });
  return finish(l, p, v, final, 2);
}

/** Saves the final parts as records, with failed checks marked and placeholders for missing parts. */
function finish(l        , p         , v             , parts       , attempts        )                          {
  const problems = checkParts(v, parts);
  const common = {
    attempts,
    fingerprint: p.fingerprint,
    originalIncluded: true,
    carriedContext: p.carried.ids,
    carriedContextTokens: p.carried.tokens,
  };
  const checkFailed = (key        , where                         )                       => {
    const pr = (problems[key] ?? []).filter((x) => x.check !== "missing");
    if (!pr.length) return undefined;
    const notes = describeProblems(pr);
    log(l, "check", `Check failed${attempts > 1 ? " after the redo, kept the better version" : ""}: ${notes.join("; ")}`, { ...where, details: { problems: notes, status: "check failed" } });
    return notes;
  };
  const missing           = [];
  for (const key of Object.keys(problems)) if (problems[key] .some((x) => x.check === "missing")) missing.push(key);
  let failed = 0;

  const digestTexts           = [];
  for (const x of v.passages) {
    const { passage } = x;
    const where = { chapterId: v.pc.id, passageId: passage.id };
    const items                = x.items.map((it) => {
      const id = `a:${it.id}`;
      const trace = { refs: [it.id], fallback: false };
      if (it.mode === "verbatim") return { id, text: it.text, trace, covers: it.id, verbatim: true };
      const text = parts.abridged[it.id];
      if (!text) return { id, text: PLACEHOLDER, trace, covers: it.id, notSummarized: true };
      const s              = { id, text, trace, covers: it.id };
      const cf = checkFailed(id, { ...where, itemId: it.id });
      if (cf) {
        s.checkFailed = cf;
        failed++;
      }
      return s;
    });
    const aWords = words(items.map((i) => i.text));
    saveRecord(l.dir, {
      stepId: abridgedStepId(passage.id),
      level: "abridged",
      chapterId: v.pc.id,
      passageId: passage.id,
      items,
      ...common,
      inputs: x.items.filter((i) => i.mode === "model").map((i) => i.id),
      counts: { words: aWords, sentences: items.reduce((a, i) => a + splitSentences(i.text).length, 0), sourceWords: words(x.items.map((i) => i.text)) },
      doneAt: nowIso(),
    });
    for (const d of x.dropped) log(l, "dropped-content", `${d.type} block ${d.id} left out of Abridged (${d.reason}).`, { ...where, itemId: d.id });
    log(l, "counts", `Abridged: ${items.length} item(s), ${aWords} words.`, { ...where, details: { items: items.length, words: aWords } });

    const refIds = items.map((i) => i.id);
    const refSet = new Set(refIds);
    const d = paragraphItems(l, "digest", parts.digest[passage.id], {
      idPrefix: `d:${passage.id}`,
      mapRef: (lab) => (refSet.has(`a:${bare(lab)}`) ? `a:${bare(lab)}` : undefined),
      fallbackRefs: refIds,
      sourceWords: words(items.filter((i) => !i.notSummarized).map((i) => i.text)),
      checkFailed: checkFailed(`d:${passage.id}`, where),
      where,
    });
    if (d.items[0]?.checkFailed) failed++;
    saveRecord(l.dir, { stepId: digestStepId(passage.id), level: "digest", chapterId: v.pc.id, passageId: passage.id, items: d.items, ...common, inputs: refIds, counts: d.counts, doneAt: nowIso() });
    digestTexts.push(...d.items.map((i) => i.text));
  }

  const where = { chapterId: v.pc.id };
  const passageIds = v.passages.map((x) => x.passage.id);
  const pidSet = new Set(passageIds);
  const e = paragraphItems(l, "essence", parts.essence, {
    idPrefix: `e:${v.pc.id}`,
    mapRef: (lab) => (pidSet.has(lab) ? lab : undefined),
    fallbackRefs: passageIds,
    sourceWords: words(digestTexts),
    checkFailed: checkFailed("e", where),
    where,
  });
  if (e.items[0]?.checkFailed) failed++;
  saveRecord(l.dir, { stepId: essenceStepId(v.pc.id), level: "essence", chapterId: v.pc.id, items: e.items, ...common, inputs: passageIds, counts: e.counts, doneAt: nowIso() });

  log(l, "inputs-read", `Chapter step read ${passageIds.length} passage(s) of the Original.`, { ...where, details: { passages: passageIds } });
  log(l, "carried-context", `Carried context: ${p.carried.ids.length} item(s), ~${p.carried.tokens} tokens.`, { ...where, details: { ids: p.carried.ids, tokens: p.carried.tokens } });
  for (const key of missing) log(l, "check", `${partName(key)} is still missing${attempts > 1 ? " after the redo" : ""}: placeholder written.`, { ...where, details: { status: "check failed" } });
  try {
    unlinkSync(pendingFile(l.dir, p.stepId));
  } catch {}
  assembleChapter(l, p.chapterIndex);
  return { result: "accepted", stepId: p.stepId, passages: passageIds.length, redone: attempts > 1, checkFailed: failed, missing: missing.length, nextHint: "Run `next` again." };
}

/** Digest or Essence items with traces; a placeholder when nothing was given. */
function paragraphItems(
  l        ,
  level                      ,
  given                           ,
  o   
                     
                                                  
                           
                        
                                      
                                   
   ,
)                                                         {
  const placeholder = !given?.length;
  const sentences = placeholder ? [{ text: PLACEHOLDER, from: [] }] : (given                 );
  const used = new Set        ();
  const traceNotes           = [];
  const items                = sentences.map((s, i) => {
    const refs = [...new Set(s.from.map(o.mapRef).filter((r)              => r !== undefined))];
    refs.forEach((r) => used.add(r));
    const fb = refs.length === 0;
    if (fb && !placeholder) traceNotes.push(`sentence ${i + 1}: ${s.from.length ? "invalid labels " + s.from.join(",") : "no labels"}`);
    const it              = { id: `${o.idPrefix}:${i + 1}`, text: s.text, trace: { refs: fb ? o.fallbackRefs : refs, fallback: fb } };
    if (placeholder) it.notSummarized = true;
    if (o.checkFailed) it.checkFailed = o.checkFailed;
    return it;
  });
  const w = words(items.map((i) => i.text));
  const counts = { words: w, sentences: items.reduce((a, i) => a + splitSentences(i.text).length, 0), sourceWords: o.sourceWords };
  log(l, "counts", `${level}: ${items.length} sentence(s), ${w} words (source ${o.sourceWords} words).`, { ...o.where, details: counts });
  if (traceNotes.length) log(l, "trace-fallback", `Trace fell back to the whole ${level === "digest" ? "passage" : "chapter"}: ${traceNotes.join("; ")}`, o.where);
  const unused = o.fallbackRefs.filter((id) => !used.has(id));
  if (!placeholder && unused.length) log(l, "coverage", `${unused.length} source item(s) no ${level} sentence draws on.`, { ...o.where, details: { unused } });
  return { items, counts };
}

// ------------------------------------------------------------------ book overview

const OVERVIEW = "overview";
const overviewFile = (dir        ) => join(dir, "summaries", "overview.json");

                           
                 
                  
                     
                     
                                                
                   
                                                                   
                                                       
 

/** The Essences of the summarized chapters, in reading order, without placeholders. */
function essencesOf(l        , live          )                                                   {
  return live
    .map((i) => {
      const pc = l.plan.chapters[i]               ;
      const items = (loadRecord(l.dir, essenceStepId(pc.id))?.items ?? []).filter((it) => !it.notSummarized);
      return { title: pc.title, text: items.map((it) => it.text).join(" "), ids: items.map((it) => it.id) };
    })
    .filter((e) => e.text);
}

function nextOverview(l        , live          )                          {
  if (existsSync(overviewFile(l.dir))) return { status: "all-done" };
  const pf = pendingFile(l.dir, OVERVIEW);
  if (existsSync(pf)) return stepInfo(readJson(pf));
  if (!essencesOf(l, live).length) return { status: "all-done", note: "No Essences to build a book overview from." };
  return startOverview(l, live, 1);
}

function startOverview(l        , live          , attempt        , first                           )                          {
  const answerFile = join(l.dir, "work", "answers", `${OVERVIEW}.a${attempt}.json`);
  const promptFile = join(l.dir, "work", "prompts", `${OVERVIEW}.a${attempt}.md`);
  const essences = essencesOf(l, live);
  const built = buildOverview({ book: l.book, plan: l.plan, essences, answerFile, ...(first ? { redoNotes: first.problems } : {}) });
  writeText(promptFile, built.text);
  const p                  = { stepId: OVERVIEW, attempt, promptFile, answerFile, fingerprint: built.fingerprint, inputs: essences.flatMap((e) => e.ids) };
  if (first) p.first = first;
  writeJson(pendingFile(l.dir, OVERVIEW), p);
  return { ...stepInfo(p), level: "overview" };
}

function overviewProblems(paragraphs          , original        )           {
  if (!paragraphs.length) return ["missing: no paragraphs were given"];
  const out           = [];
  for (const t of paragraphs) {
    const bad = missingNumbers(t, original);
    if (bad.length) out.push(`number: the number(s) ${bad.join(", ")} in "${t.slice(0, 50)}…" do not appear in the book`);
  }
  return out;
}

function acceptOverview(l        )                          {
  const pf = pendingFile(l.dir, OVERVIEW);
  if (!existsSync(pf)) return { result: "error", message: "No pending overview step. Run `next` first." };
  const p = readJson(pf)                   ;
  if (!existsSync(p.answerFile)) return { result: "error", message: `The answer file does not exist yet: ${p.answerFile}` };
  let answer     ;
  try {
    answer = parseAnswer(readFileSync(p.answerFile, "utf8"));
  } catch {
    answer = undefined;
  }
  if (!answer || typeof answer !== "object" || !Array.isArray(answer.paragraphs)) {
    return { result: "error", message: `The answer is not valid JSON in the required shape (an object with "paragraphs"). Rewrite ${p.answerFile} and run accept again; this is not a redo.` };
  }
  const live = liveChapters(l);
  const original = live.map((i) => allText(chapterOf(l, i).ch.blocks)).join("\n");
  let paragraphs           = answer.paragraphs.filter((t         ) => typeof t === "string" && t.trim()).map((t        ) => t.trim());
  let problems = overviewProblems(paragraphs, original);
  const where = { details: { level: "overview" } };
  if (problems.length && !p.first) {
    log(l, "check", `Book overview check failed; one redo.`, { details: { level: "overview", problems } });
    return { result: "redo", stepId: OVERVIEW, problems, ...startOverview(l, live, 2, { paragraphs, problems }) };
  }
  if (p.first) {
    log(l, "regeneration", "Book overview redone once.", where);
    if (badness(problems) > badness(p.first.problems)) {
      paragraphs = p.first.paragraphs;
      problems = p.first.problems;
    }
  }
  if (!paragraphs.length) paragraphs = [PLACEHOLDER];
  const checkFailed = problems.filter((x) => !x.startsWith("missing:"));
  const items                = paragraphs.map((text, i) => {
    const it              = { id: `o:${i + 1}`, text, trace: { refs: [], fallback: false } };
    if (checkFailed.length) it.checkFailed = checkFailed;
    return it;
  });
  const w = words(paragraphs);
  writeJson(overviewFile(l.dir), {
    status: "done",
    paragraphs: items,
    attempts: p.attempt,
    fingerprint: p.fingerprint,
    inputs: p.inputs,
    counts: { paragraphs: items.length, words: w, sentences: paragraphs.reduce((a, t) => a + splitSentences(t).length, 0) },
    doneAt: nowIso(),
  });
  log(l, "counts", `Book overview: ${items.length} paragraph(s), ${w} words.`, where);
  if (checkFailed.length) log(l, "check", `Check failed${p.first ? " after the redo, kept the better version" : ""}: ${checkFailed.join("; ")}`, { details: { level: "overview", problems: checkFailed, status: "check failed" } });
  if (paragraphs[0] === PLACEHOLDER) log(l, "check", "The book overview is still missing: placeholder written.", { details: { level: "overview", status: "check failed" } });
  try {
    unlinkSync(pf);
  } catch {}
  return { result: "accepted", stepId: OVERVIEW, paragraphs: items.length, redone: !!p.first, checkFailed: checkFailed.length, nextHint: "Run `next` again." };
}
