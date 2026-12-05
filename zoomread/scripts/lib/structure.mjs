// The structure pass: chapters → sections → passages and paragraph groups, decided once, in code,
// before any summarizing. The model only proposes topic shifts inside long unheaded stretches.
import { existsSync } from "node:fs";
import { join } from "node:path";
                                                                 
import { abridgedItems } from "./items.mjs";
                                                           
import { fill, loadPrompt } from "./promptfiles.mjs";
import { SKIP_TITLES, SKIP_TYPES, defaultSettings } from "./settings.mjs";
                                              
import {
  appendJsonl,
  blockNumber,
  chapterOfId,
  countWords,
  estimateTokens,
  languageName,
  nowIso,
  pad,
  readJson,
  rangeString,
  writeJson,
  writeText,
} from "./util.mjs";

                              
               
                    
                  
                     
 

                                        
                   
                 
                          
                          
                                                                               
                      
 

                 
                                          
                                        
                 
                                                              
                
                 
                      
 

                               
              
                     
                     
                    
                     
                 
 

const WEIGHT                         = { strong: 3, clear: 2, weak: 1 };

// ------------------------------------------------------------------ skippable chapters

export function skippableReason(ch             , settings          )                     {
  if (ch.landmark && SKIP_TYPES.has(ch.landmark)) return `EPUB landmark "${ch.landmark}"`;
  const title = ch.title.replace(/^[\dIVXLC.:\s-]+(?=[A-Za-z])/, "").trim();
  if (SKIP_TITLES.some((re) => re.test(ch.title.trim()) || re.test(title))) return `title "${ch.title}"`;
  const words = ch.blocks.reduce((a, b) => a + countWords(b.text), 0);
  const noteWords = ch.blocks.filter((b) => b.type === "footnote").reduce((a, b) => a + countWords(b.text), 0);
  if (words > 0 && noteWords / words > 0.9) return "it consists of notes";
  const probe              = {
    id: "probe",
    range: `${ch.id}-p0001..p${pad(Math.max(ch.blocks.length, 1), 4)}`,
    groups: [],
  };
  if (ch.blocks.length && abridgedItems(ch, probe, settings).items.length === 0) {
    return "nothing in it is left to summarize after the content rules";
  }
  return undefined;
}

// ------------------------------------------------------------------ sections and passages

function wordsOf(blocks         , start        , end        )         {
  let w = 0;
  for (let i = start; i <= end; i++) w += countWords((blocks[i]         ).text);
  return w;
}

function sectionsOf(blocks         )                                                   {
  const n = blocks.length;
  let k = 0;
  while (k < n && (blocks[k]         ).type === "heading") k++;
  const sub           = [];
  for (let i = k; i < n; i++) if ((blocks[i]         ).type === "heading") sub.push(i);
  if (!sub.length) return [{ start: 0, end: n - 1 }];
  const level = Math.min(...sub.map((i) => (blocks[i]         ).headingLevel ?? 6));
  const starts = [0];
  for (const i of sub) {
    if ((blocks[i]         ).headingLevel !== level) continue;
    if (i === 0 || i === k) continue; // right after the chapter's own heading: same section
    starts.push(i);
  }
  return starts.map((s, idx) => {
    const end = idx + 1 < starts.length ? (starts[idx + 1]          ) - 1 : n - 1;
    let title                    ;
    for (let i = s; i <= end; i++) {
      const b = blocks[i]         ;
      if (b.type === "heading" && b.headingLevel === level && i >= k) {
        if (i === s || (s === 0 && i === k)) title = b.text;
        break;
      }
    }
    const sec                                                 = { start: s, end };
    if (title !== undefined) sec.title = title;
    return sec;
  });
}

function splitSidebars(blocks         , sec                                                )          {
  const out          = [];
  let i = sec.start;
  let first = true;
  while (i <= sec.end) {
    const isSide = (blocks[i]         ).type === "sidebar";
    let j = i;
    while (j + 1 <= sec.end && ((blocks[j + 1]         ).type === "sidebar") === isSide) j++;
    const piece        = { start: i, end: j, locked: isSide, words: wordsOf(blocks, i, j), modelSplit: false };
    if (first && sec.title !== undefined) piece.title = sec.title;
    out.push(piece);
    first = false;
    i = j + 1;
  }
  return out;
}

function combine(pieces         , blocks         , min        , max        )          {
  const out          = [];
  const merge = (a       , b       )        => {
    const m        = { start: a.start, end: b.end, locked: false, words: a.words + b.words, modelSplit: false };
    if (a.title !== undefined) m.title = a.title;
    else if (b.title !== undefined) m.title = b.title;
    return m;
  };
  for (const p of pieces) {
    const prev = out[out.length - 1];
    if (prev && !prev.locked && !p.locked && (prev.words < min || p.words < min) && prev.words + p.words <= max) {
      out[out.length - 1] = merge(prev, p);
    } else out.push(p);
  }
  return out;
}

// ------------------------------------------------------------------ topic shifts

                 
                                                  
                   
                 
 

function windowsOf(blocks         , piece       , windowTokens        )                                 {
  const out                                 = [];
  const n = piece.end - piece.start + 1;
  let from = 0;
  while (from < n) {
    let to = from;
    let tokens = 0;
    while (to < n && (tokens < windowTokens || to - from < 3)) {
      tokens += estimateTokens(countWords((blocks[piece.start + to]         ).text));
      to++;
    }
    out.push({ from, to }); // [from, to) in passage-local indexes
    if (to >= n) break;
    from = Math.max(from + 1, to - 2); // the last two paragraphs repeat in the next window
  }
  return out;
}

function topicRequestsFor(
  dir        ,
  ch             ,
  piece       ,
  settings          ,
  bookTitle        ,
)                                                                                    {
  const blocks = ch.blocks;
  const key = `${ch.id}-p${pad(piece.start + 1, 4)}`;
  const wins = windowsOf(blocks, piece, settings.structureRules.topicWindowTokens);
  const requests                 = [];
  const shifts          = [];
  const invalid           = [];
  let missing = 0;
  const template = loadPrompt("levels/topic-shifts.md");
  wins.forEach((w, wi) => {
    const base = join(dir, "work", "topics", `${key}.w${wi + 1}`);
    const answerFile = base + ".answer.json";
    const promptFile = base + ".prompt.md";
    const paras           = [];
    for (let i = w.from; i < w.to; i++) {
      const b = blocks[piece.start + i]         ;
      paras.push(`[${i + 1}] ${b.type === "heading" ? "(heading) " : ""}${b.text}`);
    }
    if (!existsSync(answerFile)) {
      missing++;
      writeText(
        promptFile,
        fill(template, {
          book: bookTitle,
          chapter: ch.title,
          language: languageName(settings.language),
          first: w.from + 1,
          last: w.to,
          paragraphs: paras.join("\n\n"),
          answerFile,
        }),
      );
      requests.push({ key: `${key}.w${wi + 1}`, promptFile, answerFile, chapterId: ch.id, paragraphs: w.to - w.from, window: wi + 1 });
      return;
    }
    try {
      const raw = readJson(answerFile);
      const list = Array.isArray(raw?.shifts) ? raw.shifts : [];
      for (const s of list) {
        const p = Number(s?.paragraph);
        if (Number.isInteger(p) && p >= w.from + 1 && p <= w.to && WEIGHT[String(s?.strength)] !== undefined) {
          const sh        = { paragraph: p, strength: String(s.strength) };
          if (typeof s.label === "string") sh.label = s.label;
          shifts.push(sh);
        }
      }
    } catch (e) {
      invalid.push(`${key}.w${wi + 1}: ${(e         ).message}`);
    }
  });
  return { requests, shifts, missing, invalid };
}

/** Picks breaks that keep every part within the size limits, preferring strong shifts. */
function chooseBreaks(
  blocks         ,
  piece       ,
  shifts         ,
  min        ,
  max        ,
)                                          {
  const n = piece.end - piece.start + 1;
  const prefix = [0];
  for (let i = 0; i < n; i++) prefix.push((prefix[i]          ) + countWords((blocks[piece.start + i]         ).text));
  const total = prefix[n]          ;
  const parts = Math.max(2, Math.ceil(total / max));
  const ideal = total / parts;
  const weightAt = new Map                                       ();
  for (const s of shifts) {
    const j = s.paragraph - 1; // 0-based index where the new topic starts
    if (j < 1 || j >= n) continue;
    const w = WEIGHT[s.strength] ?? 0;
    const cur = weightAt.get(j);
    if (!cur || w > cur.w) {
      const e                                = { w };
      if (s.label !== undefined) e.label = s.label;
      weightAt.set(j, e);
    }
  }
  const INF = Number.POSITIVE_INFINITY;
  const best           = new Array(n + 1).fill(INF);
  const from           = new Array(n + 1).fill(-1);
  best[0] = 0;
  for (let j = 1; j <= n; j++) {
    // A part may not end on a heading: it stays with what follows.
    if (j < n && (blocks[piece.start + j - 1]         ).type === "heading") continue;
    for (let i = 0; i < j; i++) {
      if ((best[i]          ) === INF) continue;
      const size = (prefix[j]          ) - (prefix[i]          );
      if (size > max && j - i > 1) continue;
      let cost = (best[i]          ) + 1000 + (60 * Math.abs(size - ideal)) / ideal;
      if (size < min) cost += 5000;
      if (j < n) cost -= 100 * (weightAt.get(j)?.w ?? 0);
      if (cost < (best[j]          )) {
        best[j] = cost;
        from[j] = i;
      }
    }
  }
  if ((best[n]          ) === INF) return { pieces: [piece], usedShifts: 0 };
  const cuts           = [];
  for (let j = n; j > 0; j = from[j]          ) cuts.unshift(from[j]          );
  cuts.push(n);
  // cuts: [0, c1, ..., n]
  const out          = [];
  let used = 0;
  for (let k = 0; k + 1 < cuts.length; k++) {
    const a = cuts[k]          ;
    const b = (cuts[k + 1]          ) - 1;
    const p        = {
      start: piece.start + a,
      end: piece.start + b,
      locked: false,
      words: (prefix[b + 1]          ) - (prefix[a]          ),
      modelSplit: true,
    };
    if (k === 0 && piece.title !== undefined) p.title = piece.title;
    const sh = weightAt.get(a);
    if (k > 0 && sh) {
      used++;
      if (sh.label !== undefined) p.label = sh.label;
    }
    out.push(p);
  }
  return { pieces: out, usedShifts: used };
}

// ------------------------------------------------------------------ paragraph groups

function groupsFor(blocks         , start        , end        , short        , groupMin        , chapterId        )           {
  const groups             = [];
  let run           = [];
  const close = () => {
    let cur           = [];
    let w = 0;
    const local             = [];
    for (const idx of run) {
      cur.push(idx);
      w += countWords((blocks[idx]         ).text);
      if (w >= groupMin) {
        local.push(cur);
        cur = [];
        w = 0;
      }
    }
    if (cur.length) {
      const last = local[local.length - 1];
      if (last) last.push(...cur);
    }
    for (const g of local) if (g.length >= 2) groups.push(g);
    run = [];
  };
  for (let i = start; i <= end; i++) {
    const b = blocks[i]         ;
    if (b.type === "paragraph" && countWords(b.text) < short) run.push(i);
    else close();
  }
  close();
  return groups.map((g) => rangeString(chapterId, (g[0]          ) + 1, (g[g.length - 1]          ) + 1));
}

// ------------------------------------------------------------------ the pass

                             
                                                                            
                                                                            

export function runStructure(dir        , book          , settings          )                  {
  const rules = settings.structureRules;
  const logEntries        = [];
  const log = (type        , message        , extra                          = {}) =>
    logEntries.push({ id: `log-s${pad(logEntries.length + 1, 4)}`, at: nowIso(), type, message, ...extra });

  const pending                 = [];
  const chapters                = [];
  let modelSplitWords = 0;
  let totalWords = 0;
  const chapterWords = new Map                ();
  const toSplit                                      = [];

  // First look: which stretches need the model? (so we can ask for all of them at once)
  const layout = new Map                                            ();
  for (const ch of book.chapters) {
    const words = ch.blocks.reduce((a, b) => a + countWords(b.text), 0);
    chapterWords.set(ch.id, words);
    const reason = skippableReason(ch, settings);
    if (reason) {
      layout.set(ch.id, { skip: reason, pieces: [] });
      continue;
    }
    totalWords += words;
    if (!ch.blocks.length) {
      layout.set(ch.id, { pieces: [] });
      continue;
    }
    let pieces          = [];
    for (const sec of sectionsOf(ch.blocks)) pieces.push(...splitSidebars(ch.blocks, sec));
    pieces = combine(pieces, ch.blocks, rules.minPassageWords, rules.maxPassageWords);
    layout.set(ch.id, { pieces });
    for (const p of pieces) if (!p.locked && p.words > rules.maxPassageWords) toSplit.push({ ch, piece: p });
  }

  const splits = new Map                                             ();
  for (const { ch, piece } of toSplit) {
    const r = topicRequestsFor(dir, ch, piece, settings, book.title);
    pending.push(...r.requests);
    for (const msg of r.invalid) log("structure-decision", `Topic-shift answer unusable, ignored: ${msg}`, { chapterId: ch.id });
    if (!r.missing) {
      const res = chooseBreaks(ch.blocks, piece, r.shifts, rules.minPassageWords, rules.maxPassageWords);
      splits.set(`${ch.id}:${piece.start}`, { pieces: res.pieces, shifts: res.usedShifts });
    }
  }
  if (pending.length) {
    return {
      status: "needs-topic-shifts",
      requests: pending,
      note: `${pending.length} topic-shift request(s) written. Answer each, then run structure again.`,
    };
  }

  // Build the plan.
  for (const ch of book.chapters) {
    const lay = layout.get(ch.id)                                      ;
    const planCh              = { id: ch.id, title: ch.title, skippable: !!lay.skip, passages: [] };
    if (ch.part !== undefined) planCh.part = ch.part;
    if (lay.skip) {
      planCh.skippableReason = lay.skip;
      log("structure-decision", `Skippable: ${lay.skip}. No summaries; read only in the Original.`, { chapterId: ch.id, details: { title: ch.title } });
      chapters.push(planCh);
      continue;
    }
    let n = 0;
    for (const piece of lay.pieces) {
      const sp = splits.get(`${ch.id}:${piece.start}`);
      const parts = sp ? sp.pieces : [piece];
      if (sp) {
        modelSplitWords += piece.words;
        log("structure-decision", `Section${piece.title ? ` "${piece.title}"` : ""} (${piece.words} words) was over ${rules.maxPassageWords} words and was split into ${parts.length} passages at topic shifts (${sp.shifts} model-proposed break(s)).`, { chapterId: ch.id });
      }
      for (const part of parts) {
        n++;
        const id = `${ch.id}-s${pad(n, 2)}`;
        const pp              = {
          id,
          range: rangeString(ch.id, part.start + 1, part.end + 1),
          groups: part.locked ? [] : groupsFor(ch.blocks, part.start, part.end, rules.shortParagraphWords, rules.groupMinWords, ch.id),
        };
        if (part.title !== undefined) pp.sectionTitle = part.title;
        if (part.label !== undefined) pp.topicLabel = part.label;
        planCh.passages.push(pp);
        log(
          "structure-decision",
          part.locked
            ? `Sidebar became its own passage (${part.words} words).`
            : `${part.title ? `Section "${part.title}"` : "Passage"} (${part.words} words) became one passage${pp.groups.length ? ` with ${pp.groups.length} paragraph group(s)` : ""}.`,
          { chapterId: ch.id, passageId: id, details: { words: part.words } },
        );
      }
    }
    chapters.push(planCh);
  }

  // Warnings
  const warnings                = [];
  const warn = (code        , message        , chapterId         ) => {
    const w              = { code, blocking: rules.blockingWarnings.includes(code), message };
    if (chapterId) w.chapterId = chapterId;
    warnings.push(w);
  };
  const headingCount = book.chapters.reduce((a, c) => a + c.blocks.filter((b) => b.type === "heading").length, 0);
  if (book.tocSource === "none" && headingCount === 0) warn("no-toc-no-headings", "The EPUB has no usable table of contents and no headings, so chapters and sections are guesses.");
  const live = chapters.filter((c) => !c.skippable);
  if (live.length < rules.minChapters) warn("too-few-chapters", `Only ${live.length} chapter(s) will be summarized (the minimum is ${rules.minChapters}).`);
  for (const c of live) {
    const share = totalWords ? (chapterWords.get(c.id) ?? 0) / totalWords : 0;
    if (live.length >= 2 && share > rules.maxChapterShare) warn("one-chapter-dominates", `Chapter "${c.title}" holds ${(share * 100).toFixed(0)}% of the book's words.`, c.id);
  }
  if (totalWords && modelSplitWords / totalWords > rules.maxModelSplitShare) warn("too-much-model-splitting", `${((modelSplitWords / totalWords) * 100).toFixed(0)}% of the book needed splitting at model-proposed topic shifts.`);
  if (book.issues.some((i) => i.severity === "error")) warn("extraction-errors", "Extraction reported errors; see book.json issues.");
  const dec = book.declaredLanguage?.split("-")[0]?.toLowerCase();
  if (dec && book.detectedLanguage && dec !== book.detectedLanguage) warn("language-mismatch", `The EPUB declares "${book.declaredLanguage}" but the text looks like "${book.detectedLanguage}".`);

  const plan       = { ...settings, schemaVersion: 1, bookId: book.id, chapters, warnings };
  writeJson(join(dir, "plan.json"), plan);
  writeText(join(dir, "log.jsonl"), "");
  for (const e of logEntries) appendJsonl(join(dir, "log.jsonl"), { bookId: book.id, ...e });

  const passages = chapters.reduce((a, c) => a + c.passages.length, 0);
  return {
    status: "plan-written",
    plan,
    summary: {
      chapters: chapters.length,
      skippable: chapters.length - live.length,
      passages,
      words: totalWords,
      modelSplitWords,
      blockingWarnings: warnings.filter((w) => w.blocking).length,
    },
  };
}

export function newSettings(book          )           {
  return defaultSettings(book.language);
}

export { chapterOfId, blockNumber };
