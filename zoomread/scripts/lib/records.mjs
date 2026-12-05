// Accepted step results on disk, and the carried context built from them.
import { existsSync } from "node:fs";
import { join } from "node:path";
                                           
                                              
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
/** The one step per chapter: its prompt, answer and pending file use this id. */
export const chapterStepId = (chapterId        ) => `${chapterId}.chapter`;

                                   
                    
                         
                                                                                                           
 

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

const joinText = (items                    ) => items.map((i) => i.text).join(" ");

/**
 * Background for a chapter, untrimmed, built only from summaries that already exist:
 * the Essences of all earlier chapters, then the previous chapter's Digests.
 */
export function buildCarriedContext(
  dir        ,
  plan      ,
  bookTitle        ,
  chapterIndex        ,
)                                                  {
  const ch = plan.chapters[chapterIndex]               ;
  const lines           = [`Book: ${bookTitle}`, `Chapter: ${ch.title}`];
  const ids           = [];
  const earlier = plan.chapters.slice(0, chapterIndex).filter((c) => !c.skippable && c.passages.length);

  const essences           = [];
  for (const c of earlier) {
    const e = loadRecord(dir, essenceStepId(c.id));
    if (!e) continue;
    essences.push(`- Chapter "${c.title}": ${joinText(e.items)}`);
    ids.push(...e.items.map((i) => i.id));
  }
  if (essences.length) lines.push("", "### Earlier chapters, Essences", ...essences);

  const prev = earlier[earlier.length - 1];
  const digests           = [];
  if (prev) {
    for (const p of prev.passages) {
      const d = loadRecord(dir, digestStepId(p.id));
      if (!d) continue;
      digests.push(`- ${p.sectionTitle ? `${p.sectionTitle}: ` : ""}${joinText(d.items)}`);
      ids.push(...d.items.map((i) => i.id));
    }
  }
  if (digests.length) lines.push("", `### Previous chapter "${(prev               ).title}", Digests`, ...digests);

  const text = lines.join("\n");
  return { text, ids, tokens: estimateTokens(countWords(text)) };
}
