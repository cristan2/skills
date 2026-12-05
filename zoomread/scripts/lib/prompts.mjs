// Builds the prompt for one step, in the app's layout:
// 1 rules + level instruction + content rules + language, 2 guidance, 3 carried context, 4 source.
                                                                 
import { abridgedItems, originalText, passageBlocks } from "./items.mjs";
                                                                         
import { fill, fingerprint, loadPrompt } from "./promptfiles.mjs";
import { abridgedStepId, buildCarriedContext, digestStepId, loadRecord } from "./records.mjs";
import { loadTargets } from "./settings.mjs";
                                                             
                                           
import { countWords, languageName } from "./util.mjs";

                              
               
                                                                         
                                 
                   
                            
                                             
                                                
                      
                                                     
                         
 

export function lengthPhrase(level       , t        )         {
  if (level === "abridged") {
    if (t.maxSentences === 1) return t.maxWords ? `one full sentence of at most about ${t.maxWords} words` : "one full sentence";
    return `one or two full sentences${t.maxWords ? ` (about ${t.maxWords} words at most)` : ""}`;
  }
  const min = t.minSentences ?? 1;
  return min === t.maxSentences ? `${t.maxSentences} full sentences` : `${min} to ${t.maxSentences} full sentences`;
}

const RULE_TEXT                                         = {
  list: {
    paraphrase: "Lists: put the list into a sentence; if the items themselves are the content, a shortened list inside the sentence is fine.",
    keep: "Lists: keep their content as it is; do not drop items.",
  },
  table: {
    paraphrase: "Tables: say in words what the table shows; never change or invent a number.",
    keep: "Tables: they are kept as they are; use their figures exactly and never condense them into new numbers.",
  },
  figure: {
    paraphrase: "Figures: only the caption is available; work what it says into the text.",
    keep: "Figures: only the caption is available; use it as it is.",
  },
  quote: {
    paraphrase: "Quotations: paraphrase the quotation into the flow of the sentence.",
    keep: "Quotations: keep the quoted words as they are.",
  },
  footnote: {
    paraphrase: "Notes: work a note's point into the sentence only if it matters.",
    keep: "Notes: keep their content.",
  },
  epigraph: {
    paraphrase: "Epigraphs: mention one only if it matters to the argument.",
    keep: "Epigraphs: keep as they are.",
  },
};

function contentRulesFor(types             , settings          )         {
  const lines           = [];
  for (const t of ["list", "table", "figure", "quote", "footnote", "epigraph"]) {
    if (!types.has(t)) continue;
    const action = settings.contentRules[t] ?? "paraphrase";
    const line = RULE_TEXT[t]?.[action];
    if (line) lines.push("- " + line);
  }
  return lines.length ? "Content rules for the content in this source:\n" + lines.join("\n") : "";
}

                  
              
                 
             
                       
                              
                     
                        
 

function assemble(
  level       ,
  c        ,
  types             ,
  sourceMd        ,
  title        ,
)                                                                                                     {
  const settings = c.plan            ;
  const rulesTpl = loadPrompt("rules.md");
  const levelTpl = loadPrompt(`levels/${level}.md`);
  const target = loadTargets()[level][settings.lengthPreference[level]];
  const rules = fill(rulesTpl, { language: languageName(settings.language) });
  const levelText = fill(levelTpl, {
    length: lengthPhrase(level, target),
    contentRules: contentRulesFor(types, settings) || "(No special content types in this source.)",
  });
  const carried = buildCarriedContext(c.dir, c.plan, c.book.title, c.chapterIndex, c.passageIndex);
  const parts           = [`# ${title}`, "## Rules", rules, levelText];
  if (settings.guidance.trim()) {
    parts.push(
      "## Guidance for this book",
      "(The reader's note. It may change what you emphasize. It never lets you add or change a fact.)",
      settings.guidance.trim(),
    );
  }
  parts.push(
    "## Carried context — for reference only; don't summarize this",
    "(What came before, so you read this part in context. Do not summarize, quote or repeat it.)",
    carried.text,
    "## Source",
    sourceMd,
  );
  if (c.retryNotes?.length) {
    parts.push(
      "## Your previous answer failed these checks — fix them",
      ...c.retryNotes.map((n) => "- " + n),
      "Write a corrected answer in the same format.",
    );
  }
  parts.push("## Where to write the answer", `Write the JSON answer to this file, and nowhere else: ${c.answerFile}`);
  return {
    text: parts.join("\n\n") + "\n",
    fp: { rules: fingerprint(rulesTpl), level: fingerprint(levelTpl) },
    carried: { ids: carried.ids, tokens: carried.tokens },
  };
}

function chapterAndPassage(c        )                                                              {
  const pc = c.plan.chapters[c.chapterIndex]               ;
  const ch = c.book.chapters.find((x) => x.id === pc.id)               ;
  const passage = c.passageIndex === null ? undefined : pc.passages[c.passageIndex];
  return passage ? { ch, pc, passage } : { ch, pc };
}

// ------------------------------------------------------------------ Abridged

export function buildAbridged(c        , onlyIds           )                                          {
  const { ch, pc, passage } = chapterAndPassage(c);
  const p = passage               ;
  const all = abridgedItems(ch, p, c.plan            ).items;
  const items = all.filter((i) => i.mode === "model" && (!onlyIds || onlyIds.includes(i.id)));
  const types = new Set(items.flatMap((i) => i.blocks.map((b) => b.type)));
  const lines = items.map((i) => {
    const kind = i.blocks.length > 1 ? ` (group of ${i.blocks.length} short paragraphs, treat as one)` : i.blocks[0] && i.blocks[0].type !== "paragraph" && i.blocks[0].type !== "sidebar" ? ` (${i.blocks[0].type})` : "";
    return `[${i.id}]${kind}\n${i.text}`;
  });
  const title = `Abridged — ${c.book.title} — ${pc.title}${p.sectionTitle ? " — " + p.sectionTitle : ""} (passage ${p.id})`;
  const sourceMd = `Items to write, ${items.length} in all. Answer with one entry per item id:\n\n${lines.join("\n\n")}`;
  const a = assemble("abridged", c, types, sourceMd, title);
  return {
    text: a.text,
    labels: {},
    inputs: items.map((i) => i.id),
    originalIncluded: true,
    carried: a.carried,
    fingerprint: a.fp,
    sourceWords: items.reduce((s, i) => s + countWords(i.text), 0),
    requestedIds: items.map((i) => i.id),
    items,
  };
}

// ------------------------------------------------------------------ Digest

export function buildDigest(c        )              {
  const { ch, pc, passage } = chapterAndPassage(c);
  const p = passage               ;
  const settings = c.plan            ;
  const rec = loadRecord(c.dir, abridgedStepId(p.id));
  const sentences = (rec?.items ?? []).filter((i) => !i.notSummarized);
  const labels                         = {};
  const lines = sentences.map((s, i) => {
    labels[`A${i + 1}`] = s.id;
    return `A${i + 1}: ${s.text}`;
  });
  const blocks          = passageBlocks(ch, p);
  const original = originalText(blocks, settings);
  const limit = settings.originalFit.digestMaxWords;
  const include = limit === null || countWords(original) <= limit;
  const types = new Set(blocks.filter((b) => settings.contentRules[b.type] !== "drop" && b.type !== "paragraph" && b.type !== "heading").map((b) => b.type));
  const title = `Digest — ${c.book.title} — ${pc.title}${p.sectionTitle ? " — " + p.sectionTitle : ""} (passage ${p.id})`;
  const sourceMd = [
    "### Abridged sentences of this passage",
    lines.join("\n"),
    include ? "### The passage's original text (for accuracy)\n\n" + original : "(The original text is not included for this passage; rely on the Abridged sentences.)",
  ].join("\n\n");
  const a = assemble("digest", c, types, sourceMd, title);
  return {
    text: a.text,
    labels,
    inputs: sentences.map((s) => s.id),
    originalIncluded: include,
    carried: a.carried,
    fingerprint: a.fp,
    sourceWords: sentences.reduce((s, i) => s + countWords(i.text), 0),
    requestedIds: [],
  };
}

// ------------------------------------------------------------------ Essence

export function buildEssence(c        )              {
  const { ch, pc } = chapterAndPassage(c);
  const settings = c.plan            ;
  const labels                         = {};
  const lines           = [];
  const inputs           = [];
  let n = 0;
  let digestWords = 0;
  for (const p of pc.passages) {
    const d = loadRecord(c.dir, digestStepId(p.id));
    if (!d || !d.items.length) continue;
    n++;
    labels[`P${n}`] = p.id;
    const body = d.items.map((i) => i.text).join(" ");
    digestWords += countWords(body);
    lines.push(`P${n}${p.sectionTitle ? ` (${p.sectionTitle})` : ""}: ${body}`);
    inputs.push(...d.items.map((i) => i.id));
  }
  const original = originalText(ch.blocks, settings);
  const limit = settings.originalFit.essenceMaxWords;
  const include = limit === null || countWords(original) <= limit;
  const types = new Set(ch.blocks.filter((b) => settings.contentRules[b.type] !== "drop" && b.type !== "paragraph" && b.type !== "heading").map((b) => b.type));
  const title = `Essence — ${c.book.title} — ${pc.title}`;
  const sourceMd = [
    "### The chapter's Digests, one per passage",
    lines.join("\n\n"),
    include ? "### The chapter's original text (for accuracy)\n\n" + original : "(The original text is not included for this chapter; rely on the Digests.)",
  ].join("\n\n");
  const a = assemble("essence", c, types, sourceMd, title);
  return {
    text: a.text,
    labels,
    inputs,
    originalIncluded: include,
    carried: a.carried,
    fingerprint: a.fp,
    sourceWords: digestWords,
    requestedIds: [],
  };
}
