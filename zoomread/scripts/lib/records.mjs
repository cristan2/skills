// Accepted step results on disk, and the carried context built from them.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { CARRIED_CONTEXT_BUDGET } from "./settings.mjs";
                                           
                                              
import { countWords, estimateTokens, readJson, writeJson } from "./util.mjs";

                        
                 
                    
 

                              
             
               
               
                  
                          
                     
                                                                
                     
                                                     
                         
 

                             
                 
                                           
                    
                     
                       
                   
                                                
                   
                            
                           
                               
                                                                    
                 
 

export const stepFile = (dir        , stepId        ) => join(dir, "work", "steps", `${stepId}.json`);

export function loadRecord(dir        , stepId        )                         {
  const f = stepFile(dir, stepId);
  return existsSync(f) ? (readJson(f)              ) : undefined;
}

export function saveRecord(dir        , rec            )       {
  writeJson(stepFile(dir, rec.stepId), rec);
}

export const abridgedStepId = (passageId        ) => `${passageId}.abridged`;
export const digestStepId = (passageId        ) => `${passageId}.digest`;
export const essenceStepId = (chapterId        ) => `${chapterId}.essence`;

                                   
                    
                         
                                                                                                           
 

export function chapterSummaries(dir        , ch             )                   {
  const out                   = { chapterId: ch.id, essence: [], passages: [] };
  out.essence = loadRecord(dir, essenceStepId(ch.id))?.items ?? [];
  for (const p of ch.passages) {
    const entry                                       = {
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

                   
               
                
 

function trimGroup(items           , budgetTokens        )                                    {
  const cost = (i         ) => estimateTokens(countWords(i.text));
  const total = items.reduce((a, i) => a + cost(i), 0);
  if (total <= budgetTokens) return { kept: items, gap: false };
  if (!items.length || cost(items[0]           ) > budgetTokens) return { kept: [], gap: items.length > 0 };
  const keep = new Set        ([0]);
  let used = cost(items[0]           );
  for (let i = items.length - 1; i > 0; i--) {
    const c = cost(items[i]           );
    if (used + c > budgetTokens) break;
    keep.add(i);
    used += c;
  }
  return { kept: items.filter((_, i) => keep.has(i)), gap: keep.size < items.length };
}

const joinText = (items                    ) => items.map((i) => i.text).join(" ");

/**
 * Background for a step, built only from summaries that already exist, in priority order:
 * (1) Abridged sentences of earlier calls of the same passage (none here: a passage is one call),
 * (2) Digests of the chapter's earlier passages, (3) the previous chapter's Digests in full,
 * (4) the Essences of all earlier chapters. Trims the lowest-priority group first.
 */
export function buildCarriedContext(
  dir        ,
  plan      ,
  bookTitle        ,
  chapterIndex        ,
  passageIndex               ,
)                                                  {
  const ch = plan.chapters[chapterIndex]               ;
  const passage = passageIndex === null ? undefined : ch.passages[passageIndex];
  const header = [
    `Book: ${bookTitle}`,
    `Chapter: ${ch.title}`,
    ...(passage?.sectionTitle ? [`Section: ${passage.sectionTitle}`] : []),
  ].join("\n");
  let remaining = Math.max(0, CARRIED_CONTEXT_BUDGET - estimateTokens(countWords(header)));

  const g2            = [];
  if (passageIndex !== null) {
    for (const p of ch.passages.slice(0, passageIndex)) {
      const d = loadRecord(dir, digestStepId(p.id));
      if (d) g2.push({ text: `Earlier in this chapter${p.sectionTitle ? ` (${p.sectionTitle})` : ""}: ${joinText(d.items)}`, ids: d.items.map((i) => i.id) });
    }
  }

  const prev = [...plan.chapters.slice(0, chapterIndex)].reverse().find((c) => !c.skippable && c.passages.length);
  const g3            = [];
  if (prev) {
    for (const p of prev.passages) {
      const d = loadRecord(dir, digestStepId(p.id));
      if (d) g3.push({ text: `Previous chapter "${prev.title}"${p.sectionTitle ? `, ${p.sectionTitle}` : ""}: ${joinText(d.items)}`, ids: d.items.map((i) => i.id) });
    }
  }

  const g4            = [];
  for (const c of plan.chapters.slice(0, chapterIndex)) {
    if (c.skippable) continue;
    const e = loadRecord(dir, essenceStepId(c.id));
    if (e) g4.push({ text: `Chapter "${c.title}": ${joinText(e.items)}`, ids: e.items.map((i) => i.id) });
  }

  const lines           = [];
  const ids           = [];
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
