// plan.json defaults, the fixed rules (the app's defaults), the length targets, and the word lists the structure rules use.
import { join } from "node:path";
import { readJson, skillRoot } from "./util.mjs";

                                                      
                                                        
export const RULED_TYPES = ["list", "table", "figure", "quote", "footnote", "epigraph"]         ;

/** What plan.json holds besides the structure. Everything else is fixed in code below. */
                           
                   
                                                                                        
                   
                                                                            
                
 

export function defaultSettings(language        )           {
  return { language, guidance: "", model: "" };
}

/** What happens to each content type. Keep and drop are code behaviour; paraphrase is the model's. */
export const CONTENT_RULES                             = {
  list: "paraphrase",
  table: "keep",
  figure: "keep", // caption only
  quote: "paraphrase",
  footnote: "drop",
  epigraph: "drop",
};

export const STRUCTURE_RULES = {
  /** Passages above this are split at topic shifts. */
  maxPassageWords: 2500,
  /** Passages below this are combined with a neighbour. */
  minPassageWords: 300,
  topicWindowTokens: 3500,
  shortParagraphWords: 40,
  groupMinWords: 60,
  minChapters: 2,
  maxChapterShare: 0.5,
  maxModelSplitShare: 0.25,
  blockingWarnings: [
    "no-toc-no-headings",
    "too-few-chapters",
    "one-chapter-dominates",
    "too-much-model-splitting",
    "extraction-errors",
  ],
};

/** Tokens of earlier summaries given to each step as background. */
export const CARRIED_CONTEXT_BUDGET = 1500;

/** The "longer than its source" check ignores sources shorter than this many words. */
export const LONGER_THAN_SOURCE_MIN_WORDS = 10;

                         
                        
                       
                           
 

                          
                                
                               
                                 
                                                                             
                                
 

let cachedTargets                     ;
export function loadTargets()          {
  if (!cachedTargets) cachedTargets = readJson(join(skillRoot(), "prompts", "targets.json"))           ;
  return cachedTargets;
}

/** The length target for a level: the app's standard length. */
export function targetFor(level       )         {
  return loadTargets()[level].standard;
}

/** EPUB `epub:type` landmarks that mark front or back matter with no argument of its own. */
export const SKIP_TYPES = new Set([
  "cover", "titlepage", "halftitlepage", "halftitle", "toc", "imprint", "copyright-page", "colophon",
  "dedication", "acknowledgments", "acknowledgements", "endnotes", "footnotes", "rearnotes",
  "bibliography", "index", "loi", "lot", "contributors", "other-credits", "credits", "errata",
  "notes", "epigraph-page", "uncopyright", "publisher", "aboutauthor", "about-the-author",
]);

/** Titles of skippable chapters. Foreword, preface, introduction, conclusion and epilogue are NOT here. */
export const SKIP_TITLES           = [
  /^(table of )?contents$/i,
  /^copyright( page| notice)?$/i,
  /^(un)?copyright/i,
  /^dedication$/i,
  /^acknowledg(e)?ments?$/i,
  /^(end ?)?notes?$/i,
  /^notes (to|on) the text$/i,
  /^bibliograph(y|ical note)?s?$/i,
  /^(selected |further |suggested )?(reading|references|sources)$/i,
  /^index$/i,
  /^about the (author|authors|publisher|translator)$/i,
  /^colophon$/i,
  /^imprint$/i,
  /^title ?page$/i,
  /^half.?title( page)?$/i,
  /^cover$/i,
  /^also by\b/i,
  /^list of (illustrations|figures|tables|plates)$/i,
  /^(project gutenberg|license|licence|the full project gutenberg)/i,
  /^(a )?note on the (text|edition)$/i,
];
