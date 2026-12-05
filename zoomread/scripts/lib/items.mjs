// What the Abridged level has to summarize in a passage, after the content rules.
                                                       
                                                          
import { blockNumber, parseRange, rangeString } from "./util.mjs";

                              
             
                        
                
                   
                      
 
                              
             
                
                
                     
                           
                          
 

/** One thing Abridged covers: a paragraph, a paragraph group, or another kept block. */
                               
                                                                                                   
             
                  
                                                                                          
                             
                                                                  
               
 

                               
             
               
                 
 

/** What a content rule says about a block. Paragraphs, sidebars and headings have no rule. */
export function ruleOf(block       , settings          )                                  {
  if (block.type === "heading") return "heading";
  if (block.type === "paragraph" || block.type === "sidebar") return "text";
  const action = settings.contentRules[block.type] ?? "paraphrase";
  // A figure is only ever its caption; without a caption it is dropped whatever the rule says.
  if (block.type === "figure" && !block.text.trim()) return "drop";
  return action;
}

export function passageBlocks(chapter             , passage             )          {
  const r = parseRange(passage.range);
  if (!r) throw new Error("Bad passage range " + passage.range);
  return chapter.blocks.filter((b) => {
    const n = blockNumber(b.id);
    return n >= r.from && n <= r.to;
  });
}

export function abridgedItems(
  chapter             ,
  passage             ,
  settings          ,
)                                                     {
  const blocks = passageBlocks(chapter, passage);
  const groupEnd = new Map                ();
  for (const g of passage.groups) {
    const r = parseRange(g);
    if (r) groupEnd.set(r.from, r.to);
  }
  const items                 = [];
  const dropped                 = [];
  let i = 0;
  while (i < blocks.length) {
    const b = blocks[i]         ;
    const n = blockNumber(b.id);
    const rule = ruleOf(b, settings);
    if (rule === "heading") {
      i++;
      continue;
    }
    if (rule === "drop") {
      dropped.push({ id: b.id, type: b.type, reason: `content rule for ${b.type}: drop` });
      i++;
      continue;
    }
    const end = rule === "text" ? groupEnd.get(n) : undefined;
    if (end !== undefined && end > n) {
      const members = blocks.filter((x) => blockNumber(x.id) >= n && blockNumber(x.id) <= end);
      items.push({
        id: rangeString(chapter.id, n, end),
        blocks: members,
        mode: "model",
        text: members.map((m) => m.text).join("\n"),
      });
      i += members.length;
      continue;
    }
    items.push({ id: b.id, blocks: [b], mode: rule === "keep" ? "verbatim" : "model", text: b.text });
    i++;
  }
  return { items, dropped };
}

/** The Original as Digest and Essence read it: blocks the content rules drop are left out. */
export function originalText(blocks         , settings          )         {
  const parts           = [];
  for (const b of blocks) {
    const rule = ruleOf(b, settings);
    if (rule === "drop") continue;
    if (rule === "heading") parts.push("## " + b.text);
    else parts.push(b.text);
  }
  return parts.join("\n\n");
}

export function allText(blocks         )         {
  return blocks.map((b) => b.text).join("\n");
}
