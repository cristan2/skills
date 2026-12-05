// Automatic checks run right after each generation. They read the same targets the prompts use.
import { loadTargets } from "./settings.mjs";
                                                     
import { countWords, splitSentences } from "./util.mjs";

                          
                                                                                              
                  
                  
 

/** Canonical form of a number written in digits, so formatting variants compare equal. */
function canonicalNumber(token        )         {
  if (/^\d{1,3}([.,]\d{3})+$/.test(token)) return token.replace(/[.,]/g, ""); // 1,000 = 1.000 = 1000
  const m = /^(\d+)[.,](\d+)$/.exec(token);
  if (m) return `${m[1]}.${m[2]}`; // decimal comma or point
  return token;
}

export function numbersIn(text        )           {
  const out = new Set        ();
  // "1 000" style groups with a thin or no-break space count as one number.
  const cleaned = text.replace(/(\d)[   ](?=\d{3}(?!\d))/g, "$1");
  for (const m of cleaned.matchAll(/\d+(?:[.,]\d+)*/g)) out.add(canonicalNumber(m[0]));
  return [...out];
}

export function missingNumbers(summary        , original        )           {
  const have = new Set(numbersIn(original));
  return numbersIn(summary).filter((n) => !have.has(n));
}

                                  
                
                    
                      
 

/** Abridged: one item's text against its target. */
export function judgeAbridged(text        , settings          )                  {
  const t = loadTargets();
  const target = t.abridged[settings.lengthPreference.abridged];
  const words = countWords(text);
  const sentences = splitSentences(text).length;
  const overWords = target.maxWords != null && words > target.maxWords * t.abridgedWordTolerance;
  return { words, sentences, overTarget: overWords || sentences > target.maxSentences };
}

/** Digest or Essence: all sentences of one summary against its target. */
export function judgeParagraph(level                            , texts          , settings          )                  {
  const target = loadTargets()[level][settings.lengthPreference[level]];
  const words = texts.reduce((a, s) => a + countWords(s), 0);
  const sentences = texts.reduce((a, s) => a + Math.max(1, splitSentences(s).length), 0);
  return { words, sentences, overTarget: sentences > target.maxSentences };
}

export function longerThanSource(summaryWords        , sourceWords        , minSourceWords        )          {
  return sourceWords >= minSourceWords && summaryWords >= sourceWords;
}

/** Strips a ```json fence if the model added one, then parses. */
export function parseAnswer(raw        )      {
  let s = raw.trim();
  const fence = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(s);
  if (fence) s = (fence[1]          ).trim();
  return JSON.parse(s);
}

export function describeProblems(problems           )           {
  return problems.map((p) => `${p.itemId ? p.itemId + ": " : ""}${p.message}`);
}
