// Defaults for plan.json, the length targets, and the word lists the structure rules use.
import { join } from "node:path";
import { readJson, skillRoot } from "./util.mjs";

                                                      
                                                           
                                                        
export const RULED_TYPES = ["list", "table", "figure", "quote", "footnote", "epigraph"]         ;

                           
                   
                                              
                                           
                   
                            
                            
                              
                                
                          
                        
                            
                               
                               
    
                   
                               
     
                                                                                            
                                                                                                 
                                                                                     
     
                                                                                 
                                                                                         
                                   
                                                                            
                
 

export function defaultSettings(language        )           {
  return {
    language,
    lengthPreference: { essence: "standard", digest: "standard", abridged: "standard" },
    contentRules: {
      list: "paraphrase",
      table: "keep",
      figure: "keep",
      quote: "paraphrase",
      footnote: "drop",
      epigraph: "drop",
    },
    structureRules: {
      maxPassageWords: 2500,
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
    },
    guidance: "",
    carriedContextBudget: 1500,
    originalFit: { digestMaxWords: null, essenceMaxWords: null },
    longerThanSourceMinWords: 10,
    model: "",
  };
}

                         
                        
                       
                           
 

                          
                                      
                                     
                                       
                                                                             
                                
 

let cachedTargets                     ;
export function loadTargets()          {
  if (!cachedTargets) cachedTargets = readJson(join(skillRoot(), "prompts", "targets.json"))           ;
  return cachedTargets;
}

export function targetFor(settings          , level       )         {
  return loadTargets()[level][settings.lengthPreference[level]];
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
