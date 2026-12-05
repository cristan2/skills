// Defaults for plan.json, the length targets, and the word lists the structure rules use.
import { join } from "node:path";
import { readJson, skillRoot } from "./util.ts";

export type Level = "essence" | "digest" | "abridged";
export type LengthPref = "shorter" | "standard" | "longer";
export type RuleAction = "drop" | "keep" | "paraphrase";
export const RULED_TYPES = ["list", "table", "figure", "quote", "footnote", "epigraph"] as const;

export interface Settings {
  language: string;
  lengthPreference: Record<Level, LengthPref>;
  contentRules: Record<string, RuleAction>;
  structureRules: {
    maxPassageWords: number;
    minPassageWords: number;
    topicWindowTokens: number;
    shortParagraphWords: number;
    groupMinWords: number;
    minChapters: number;
    maxChapterShare: number;
    maxModelSplitShare: number;
    blockingWarnings: string[];
  };
  guidance: string;
  carriedContextBudget: number;
  /**
   * How much Original Digest and Essence read. null = always the whole Original they cover.
   * A number = a word limit; above it the Original is left out and only the level below is read.
   * The app's local model uses roughly 1,900 words for Digest and 2,000 for Essence.
   */
  originalFit: { digestMaxWords: number | null; essenceMaxWords: number | null };
  /** The "longer than its source" check ignores sources shorter than this many words. */
  longerThanSourceMinWords: number;
  /** Free text recorded in the report, e.g. the model that did the work. */
  model: string;
}

export function defaultSettings(language: string): Settings {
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

export interface Target {
  minSentences?: number;
  maxSentences: number;
  maxWords?: number | null;
}

export interface Targets {
  essence: Record<LengthPref, Target>;
  digest: Record<LengthPref, Target>;
  abridged: Record<LengthPref, Target>;
  /** Abridged word targets are "about"; the check allows this much slack. */
  abridgedWordTolerance: number;
}

let cachedTargets: Targets | undefined;
export function loadTargets(): Targets {
  if (!cachedTargets) cachedTargets = readJson(join(skillRoot(), "prompts", "targets.json")) as Targets;
  return cachedTargets;
}

export function targetFor(settings: Settings, level: Level): Target {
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
export const SKIP_TITLES: RegExp[] = [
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
