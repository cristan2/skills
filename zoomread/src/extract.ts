// Extraction: EPUB → book.json. Code only; the model never touches the Original.
import { basename } from "node:path";
import { documentTypes, openEpub } from "./epub.ts";
import type { TocEntry } from "./epub.ts";
import {
  attr,
  byName,
  classes,
  elChildren,
  epubTypes,
  findAll,
  findFirst,
  innerHtml,
  isBlockName,
  parseHtml,
  textOf,
} from "./html.ts";
import type { HEl, HNode } from "./html.ts";
import { SKIP_TYPES } from "./settings.ts";
import { blockId, chapterIdOf, countWords, sha256, slugify, nowIso } from "./util.ts";

export type BlockType = "paragraph" | "heading" | "list" | "table" | "figure" | "quote" | "footnote" | "epigraph" | "sidebar";

export interface Block {
  id: string;
  type: BlockType;
  headingLevel?: number;
  text: string;
  html: string;
}
export interface BookChapter {
  id: string;
  title: string;
  part?: string;
  landmark?: string;
  blocks: Block[];
}
export interface BookFile {
  schemaVersion: 1;
  id: string;
  title: string;
  author?: string;
  language: string;
  declaredLanguage?: string;
  detectedLanguage?: string;
  source: { fileName: string; sha256: string };
  importedAt: string;
  tocSource: "nav" | "ncx" | "none";
  issues: { severity: "error" | "warning"; message: string; chapterId?: string }[];
  chapters: BookChapter[];
}

interface RawBlock {
  type: BlockType;
  level?: number;
  text: string;
  html: string;
  anchors: string[];
}

const FOOTNOTE_TYPES = ["footnote", "endnote", "rearnote", "footnotes", "endnotes", "rearnotes", "note"];

interface Ctx {
  footnote: boolean;
  sidebar: boolean;
}

// ------------------------------------------------------------------ one document

function extractDoc(root: HEl): RawBlock[] {
  const out: RawBlock[] = [];
  let pending: string[] = [];
  const body = findFirst(root, (e) => e.name === "body") ?? root;

  const subtreeIds = (el: HEl): string[] => [
    ...(el.attrs["id"] ? [el.attrs["id"]] : []),
    ...findAll(el, (e) => !!e.attrs["id"]).map((e) => e.attrs["id"] as string),
  ];

  const emit = (type: BlockType, text: string, html: string, el?: HEl, level?: number) => {
    const anchors = [...pending, ...(el ? subtreeIds(el) : [])];
    if (!text.trim()) {
      pending = anchors; // keep ids for the next real block
      return;
    }
    pending = [];
    const b: RawBlock = { type, text, html, anchors };
    if (level !== undefined) b.level = level;
    out.push(b);
  };

  const paraType = (ctx: Ctx): BlockType => (ctx.footnote ? "footnote" : ctx.sidebar ? "sidebar" : "paragraph");

  const emitInline = (nodes: HNode[], ctx: Ctx) => {
    const holder: HEl = { t: "el", name: "p", attrs: {}, children: nodes, parent: null };
    emit(paraType(ctx), textOf(holder), `<p>${innerHtml(holder, false)}</p>`);
  };

  const listText = (list: HEl): string => {
    const items = elChildren(list).filter((e) => e.name === "li" || e.name === "dt" || e.name === "dd");
    return items.map((li) => "- " + textOf(li)).join("\n");
  };

  const tableText = (table: HEl): string =>
    byName(table, "tr")
      .map((tr) => elChildren(tr).map((c) => textOf(c)).join(" | "))
      .join("\n");

  const walk = (el: HEl, ctxIn: Ctx) => {
    const name = el.name;
    if (el.attrs["id"]) pending.push(el.attrs["id"]);
    if (["script", "style", "head", "nav", "hr", "svg", "title"].includes(name)) return;
    const types = epubTypes(el);
    const cls = classes(el);
    const ctx: Ctx = {
      footnote: ctxIn.footnote || types.some((t) => FOOTNOTE_TYPES.includes(t) && t !== "note"),
      sidebar: ctxIn.sidebar || types.includes("sidebar") || cls.includes("sidebar"),
    };

    if (/^h[1-6]$/.test(name)) {
      emit("heading", textOf(el), `<${name}>${innerHtml(el, false)}</${name}>`, el, Number(name[1]));
      return;
    }
    if (name === "p") {
      emit(paraType(ctx), textOf(el), `<p>${innerHtml(el, false)}</p>`, el);
      return;
    }
    if (name === "ul" || name === "ol" || name === "dl") {
      const noteItems = elChildren(el).filter((li) => epubTypes(li).some((t) => FOOTNOTE_TYPES.includes(t)));
      if (ctx.footnote || noteItems.length) {
        for (const li of elChildren(el).filter((e) => e.name === "li")) {
          if (li.attrs["id"]) pending.push(li.attrs["id"]);
          emit("footnote", textOf(li), `<p>${innerHtml(li, false)}</p>`, li);
        }
        return;
      }
      emit(ctx.sidebar ? "sidebar" : "list", listText(el), `<${name}>${innerHtml(el, true)}</${name}>`, el);
      return;
    }
    if (name === "table") {
      emit(ctx.sidebar ? "sidebar" : "table", tableText(el), `<table>${innerHtml(el, true)}</table>`, el);
      return;
    }
    if (name === "figure") {
      const cap = findFirst(el, (e) => e.name === "figcaption");
      const text = cap ? textOf(cap) : "";
      emit("figure", text, cap ? `<figure><figcaption>${innerHtml(cap, false)}</figcaption></figure>` : "", el);
      return;
    }
    if (name === "blockquote") {
      emit("quote", textOf(el), `<blockquote>${innerHtml(el, true)}</blockquote>`, el);
      return;
    }
    if (types.includes("epigraph") || cls.includes("epigraph")) {
      emit("epigraph", textOf(el), `<blockquote>${innerHtml(el, true)}</blockquote>`, el);
      return;
    }

    // A container (div, section, aside, body, li ...): recurse, gathering loose inline runs.
    const kids = el.children;
    const hasBlockChild = kids.some((c) => c.t === "el" && isBlockName(c.name));
    if (!hasBlockChild) {
      if (name === "li" || name === "dd" || name === "dt") {
        emit(paraType(ctx), textOf(el), `<p>${innerHtml(el, false)}</p>`, el);
      } else if (kids.length) {
        emitInline(kids, ctx);
      }
      return;
    }
    let run: HNode[] = [];
    const flush = () => {
      if (run.length) emitInline(run, ctx);
      run = [];
    };
    for (const c of kids) {
      if (c.t === "el" && isBlockName(c.name)) {
        flush();
        walk(c, ctx);
      } else {
        run.push(c);
      }
    }
    flush();
  };

  walk(body, { footnote: false, sidebar: false });
  return out;
}

// ------------------------------------------------------------------ language

const STOPWORDS: Record<string, string[]> = {
  en: ["the", "and", "of", "to", "in", "that", "is", "was", "it", "for", "with", "as", "his", "which"],
  fr: ["le", "la", "les", "de", "des", "et", "un", "une", "que", "qui", "dans", "pour", "est", "il"],
  de: ["der", "die", "das", "und", "ist", "nicht", "ein", "eine", "zu", "mit", "den", "von", "sich", "auf"],
  es: ["el", "la", "los", "las", "de", "que", "y", "en", "un", "una", "es", "por", "con", "para"],
  it: ["il", "lo", "la", "di", "che", "e", "un", "una", "per", "non", "con", "del", "della", "sono"],
  pt: ["o", "a", "os", "as", "de", "que", "e", "um", "uma", "para", "com", "não", "em", "do"],
  ro: ["și", "de", "în", "la", "cu", "care", "este", "nu", "un", "o", "pe", "din", "că", "se"],
  nl: ["de", "het", "een", "en", "van", "dat", "is", "niet", "met", "op", "voor", "zijn", "te", "die"],
};

export function detectLanguage(text: string): string | undefined {
  const words = text.toLowerCase().match(/[\p{L}]+/gu) ?? [];
  if (words.length < 200) return undefined;
  const sample = words.slice(0, 5000);
  let best = "";
  let bestScore = 0;
  let second = 0;
  for (const [lang, list] of Object.entries(STOPWORDS)) {
    const set = new Set(list);
    const score = sample.filter((w) => set.has(w)).length / sample.length;
    if (score > bestScore) {
      second = bestScore;
      bestScore = score;
      best = lang;
    } else if (score > second) second = score;
  }
  return bestScore > 0.08 && bestScore > second * 1.3 ? best : undefined;
}

// ------------------------------------------------------------------ the whole book

interface DocBlocks {
  path: string;
  types: string[];
  blocks: RawBlock[];
}

function isPart(entry: TocEntry, docWords: Map<string, number>): boolean {
  if (!entry.children.length) return false;
  if (entry.headingOnly) return true;
  if (/^(part|book|volume)\b/i.test(entry.title)) return true;
  return (docWords.get(entry.path) ?? 0) < 120 && entry.children.every((c) => c.path !== entry.path);
}

const GENERIC_TYPES = new Set(["bodymatter", "frontmatter", "backmatter", "fiction", "non-fiction", "nonfiction", "chapter", "part", "volume", "division", "z3998"]);

function pickLandmark(types: string[]): string | undefined {
  return types.find((t) => SKIP_TYPES.has(t)) ?? types.find((t) => !GENERIC_TYPES.has(t));
}

export function extractBook(epubPath: string): BookFile {
  const pkg = openEpub(epubPath);
  const issues: BookFile["issues"] = [...pkg.issues];

  const docs: DocBlocks[] = pkg.spine.map((d) => {
    try {
      const root = parseHtml(d.read());
      return { path: d.path, types: [...new Set([...d.landmarks, ...documentTypes(root)])], blocks: extractDoc(root) };
    } catch (e) {
      issues.push({ severity: "error", message: `Could not read ${d.path}: ${(e as Error).message}` });
      return { path: d.path, types: d.landmarks, blocks: [] };
    }
  });

  // One stream of blocks across the spine.
  const stream: { raw: RawBlock; doc: number }[] = [];
  const docStart: number[] = [];
  const docWords = new Map<string, number>();
  docs.forEach((d, di) => {
    docStart.push(stream.length);
    let w = 0;
    for (const raw of d.blocks) {
      stream.push({ raw, doc: di });
      w += countWords(raw.text);
    }
    docWords.set(d.path, w);
  });
  const docIndexByPath = new Map(docs.map((d, i) => [d.path, i]));

  // Chapter entries from the table of contents.
  let entries: { entry: TocEntry; part?: string }[] = [];
  const top = pkg.toc;
  if (top.some((e) => isPart(e, docWords))) {
    for (const e of top) {
      if (isPart(e, docWords)) {
        // A "Part" that just repeats the book's title is the table of contents' own wrapper, not a Part.
        const label = e.title.trim().toLowerCase() === pkg.title.trim().toLowerCase() ? undefined : e.title;
        for (const c of e.children) entries.push(label === undefined ? { entry: c } : { entry: c, part: label });
      }
      else entries.push({ entry: e });
    }
  } else {
    entries = top.map((entry) => ({ entry }));
  }

  let tocSource = pkg.tocSource;
  if (!entries.length) {
    tocSource = "none";
    issues.push({ severity: "warning", message: "The EPUB has no usable table of contents; chapters were cut from its content documents." });
    docs.forEach((d) => {
      if ((docWords.get(d.path) ?? 0) < 100) return;
      const h = d.blocks.find((b) => b.type === "heading");
      entries.push({ entry: { title: h?.text ?? basename(d.path), path: d.path, fragment: "", children: [] } });
    });
  }

  // Where each chapter starts in the stream.
  const starts: { index: number; entry: TocEntry; part?: string }[] = [];
  for (const { entry, part } of entries) {
    const di = docIndexByPath.get(entry.path);
    if (di === undefined) {
      issues.push({ severity: "warning", message: `Table of contents entry "${entry.title}" points to a missing document (${entry.path}).` });
      continue;
    }
    let index = docStart[di] as number;
    const docEnd = di + 1 < docStart.length ? (docStart[di + 1] as number) : stream.length;
    if (docEnd === index) {
      issues.push({ severity: "warning", message: `Table of contents entry "${entry.title}" points to an empty document.` });
      continue;
    }
    if (entry.fragment) {
      let found = -1;
      for (let k = index; k < docEnd; k++) {
        if ((stream[k] as { raw: RawBlock }).raw.anchors.includes(entry.fragment)) {
          found = k;
          break;
        }
      }
      if (found >= 0) index = found;
      else issues.push({ severity: "warning", message: `Anchor #${entry.fragment} of "${entry.title}" was not found; the chapter starts at the top of its document.` });
    }
    const s: { index: number; entry: TocEntry; part?: string } = { index, entry };
    if (part !== undefined) s.part = part;
    starts.push(s);
  }
  starts.sort((a, b) => a.index - b.index);
  const uniq = starts.filter((s, i) => i === 0 || s.index !== (starts[i - 1] as { index: number }).index);

  // Where the last chapter ends: before the first later document that is skippable matter.
  let streamEnd = stream.length;
  if (uniq.length) {
    const lastDoc = (stream[(uniq[uniq.length - 1] as { index: number }).index] as { doc: number }).doc;
    for (let di = lastDoc + 1; di < docs.length; di++) {
      if ((docs[di] as DocBlocks).types.some((t) => SKIP_TYPES.has(t)) && docStart[di] !== undefined && (docs[di] as DocBlocks).blocks.length) {
        streamEnd = docStart[di] as number;
        break;
      }
    }
  }

  const chapters: BookChapter[] = [];
  const addChapter = (title: string, from: number, to: number, part?: string) => {
    const id = chapterIdOf(chapters.length + 1);
    const startDoc = docs[(stream[from] as { doc: number }).doc] as DocBlocks;
    const blocks: Block[] = [];
    let n = 0;
    for (let k = from; k < to; k++) {
      const raw = (stream[k] as { raw: RawBlock }).raw;
      n++;
      const b: Block = { id: blockId(id, n), type: raw.type, text: raw.text, html: raw.html };
      if (raw.level !== undefined) b.headingLevel = raw.level;
      blocks.push(b);
    }
    const ch: BookChapter = { id, title, blocks };
    if (part !== undefined) ch.part = part;
    const lm = pickLandmark(startDoc.types);
    if (lm) ch.landmark = lm;
    chapters.push(ch);
  };

  if (uniq.length) {
    const first = uniq[0] as { index: number };
    let leadingWords = 0;
    for (let k = 0; k < first.index; k++) leadingWords += countWords((stream[k] as { raw: RawBlock }).raw.text);
    if (leadingWords >= 200) addChapter("Front matter", 0, first.index);
    uniq.forEach((s, i) => {
      const end = i + 1 < uniq.length ? (uniq[i + 1] as { index: number }).index : streamEnd;
      if (end > s.index) addChapter(s.entry.title || `Chapter ${chapters.length + 1}`, s.index, end, s.part);
    });
  }

  if (!chapters.length) issues.push({ severity: "error", message: "No readable text was extracted from this EPUB." });

  // Language
  const allText = chapters.flatMap((c) => c.blocks.map((b) => b.text)).join(" ");
  const declared = pkg.language || undefined;
  const detected = detectLanguage(allText);
  const language = declared ?? detected ?? "en";

  const sha = sha256(pkg.sourceBytes);
  const book: BookFile = {
    schemaVersion: 1,
    id: `${slugify(pkg.title)}-${sha.slice(0, 8)}`,
    title: pkg.title,
    language,
    source: { fileName: basename(epubPath), sha256: sha },
    importedAt: nowIso(),
    tocSource,
    issues,
    chapters,
  };
  if (pkg.author) book.author = pkg.author;
  if (declared) book.declaredLanguage = declared;
  if (detected) book.detectedLanguage = detected;
  return book;
}
