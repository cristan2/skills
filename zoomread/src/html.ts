// A small, forgiving HTML/XML parser and the text/HTML helpers extraction needs.
// EPUB content is XHTML, so a tolerant tree builder is enough; no external dependency.

export interface HText {
  t: "text";
  text: string;
}
export interface HEl {
  t: "el";
  name: string;
  attrs: Record<string, string>;
  children: HNode[];
  parent: HEl | null;
}
export type HNode = HText | HEl;

const VOID = new Set(["br", "img", "hr", "meta", "link", "input", "col", "area", "base", "wbr", "source", "track"]);
const RAW = new Set(["script", "style"]);

const NAMED: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—",
  hellip: "…", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", laquo: "«", raquo: "»",
  copy: "©", reg: "®", trade: "™", deg: "°", sect: "§", para: "¶", middot: "·", bull: "•",
  times: "×", divide: "÷", minus: "−", plusmn: "±", frac12: "½", frac14: "¼", frac34: "¾",
  eacute: "é", egrave: "è", ecirc: "ê", euml: "ë", aacute: "á", agrave: "à", acirc: "â",
  auml: "ä", aring: "å", ccedil: "ç", iacute: "í", icirc: "î", iuml: "ï", ntilde: "ñ",
  oacute: "ó", ocirc: "ô", ouml: "ö", uacute: "ú", ucirc: "û", uuml: "ü", szlig: "ß",
  Eacute: "É", Aacute: "Á", Ouml: "Ö", Uuml: "Ü", Auml: "Ä", oelig: "œ", OElig: "Œ",
  thinsp: " ", ensp: " ", emsp: " ", dagger: "†", Dagger: "‡", prime: "′", Prime: "″",
};

export function decodeEntities(s: string): string {
  if (!s.includes("&")) return s;
  return s.replace(/&(#x[0-9a-fA-F]+|#\d+|[A-Za-z][A-Za-z0-9]*);/g, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1] === "x" || body[1] === "X" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      try {
        return String.fromCodePoint(code);
      } catch {
        return whole;
      }
    }
    return NAMED[body] ?? whole;
  });
}

function newEl(name: string, attrs: Record<string, string>, parent: HEl | null): HEl {
  return { t: "el", name, attrs, children: [], parent };
}

export function parseHtml(src: string): HEl {
  const root = newEl("#root", {}, null);
  let cur = root;
  const n = src.length;
  let i = 0;
  const addText = (raw: string, decode: boolean) => {
    if (!raw) return;
    cur.children.push({ t: "text", text: decode ? decodeEntities(raw) : raw });
  };
  while (i < n) {
    const lt = src.indexOf("<", i);
    if (lt < 0) {
      addText(src.slice(i), true);
      break;
    }
    if (lt > i) addText(src.slice(i, lt), true);
    if (src.startsWith("<!--", lt)) {
      const e = src.indexOf("-->", lt + 4);
      i = e < 0 ? n : e + 3;
      continue;
    }
    if (src.startsWith("<![CDATA[", lt)) {
      const e = src.indexOf("]]>", lt);
      addText(src.slice(lt + 9, e < 0 ? n : e), false);
      i = e < 0 ? n : e + 3;
      continue;
    }
    const next = src[lt + 1];
    if (next === "!" || next === "?") {
      const e = src.indexOf(">", lt);
      i = e < 0 ? n : e + 1;
      continue;
    }
    if (next === "/") {
      const e = src.indexOf(">", lt);
      const name = src.slice(lt + 2, e < 0 ? n : e).trim().toLowerCase();
      let p: HEl | null = cur;
      while (p && p.name !== name) p = p.parent;
      if (p && p.parent) cur = p.parent;
      i = e < 0 ? n : e + 1;
      continue;
    }
    const nameMatch = /^[A-Za-z][^\s/>]*/.exec(src.slice(lt + 1, lt + 80));
    if (!nameMatch) {
      addText("<", false);
      i = lt + 1;
      continue;
    }
    const name = nameMatch[0].toLowerCase();
    let j = lt + 1 + nameMatch[0].length;
    let quote = "";
    const attrStart = j;
    while (j < n) {
      const c = src[j] as string;
      if (quote) {
        if (c === quote) quote = "";
      } else if (c === '"' || c === "'") quote = c;
      else if (c === ">") break;
      j++;
    }
    let attrSrc = src.slice(attrStart, j);
    const selfClose = attrSrc.endsWith("/");
    if (selfClose) attrSrc = attrSrc.slice(0, -1);
    const attrs: Record<string, string> = {};
    const attrRe = /([^\s=/"'>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
    for (let m = attrRe.exec(attrSrc); m; m = attrRe.exec(attrSrc)) {
      attrs[(m[1] as string).toLowerCase()] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? "");
    }
    i = j + 1;
    const el = newEl(name, attrs, cur);
    cur.children.push(el);
    if (RAW.has(name) && !selfClose) {
      const close = src.toLowerCase().indexOf("</" + name, i);
      i = close < 0 ? n : src.indexOf(">", close) + 1 || n;
      continue;
    }
    if (!VOID.has(name) && !selfClose) cur = el;
  }
  return root;
}

// ------------------------------------------------------------------ queries

export function attr(el: HEl, name: string): string {
  return el.attrs[name] ?? "";
}

/** The whitespace-separated tokens of `epub:type` (also `role`, which maps to the same idea). */
export function epubTypes(el: HEl): string[] {
  const raw = (el.attrs["epub:type"] ?? "") + " " + (el.attrs["role"] ?? "").replace(/^doc-/, "");
  return raw
    .split(/\s+/)
    .map((t) => t.replace(/^[a-z0-9]+:/i, "").replace(/^doc-/, "").toLowerCase())
    .filter(Boolean);
}

export function classes(el: HEl): string[] {
  return (el.attrs["class"] ?? "").toLowerCase().split(/\s+/).filter(Boolean);
}

export function elChildren(el: HEl): HEl[] {
  return el.children.filter((c): c is HEl => c.t === "el");
}

export function findAll(el: HEl, pred: (e: HEl) => boolean, out: HEl[] = []): HEl[] {
  for (const c of el.children) {
    if (c.t !== "el") continue;
    if (pred(c)) out.push(c);
    findAll(c, pred, out);
  }
  return out;
}

export function findFirst(el: HEl, pred: (e: HEl) => boolean): HEl | undefined {
  for (const c of el.children) {
    if (c.t !== "el") continue;
    if (pred(c)) return c;
    const r = findFirst(c, pred);
    if (r) return r;
  }
  return undefined;
}

export function byName(el: HEl, name: string): HEl[] {
  return findAll(el, (e) => e.name === name);
}

const BLOCK_NAMES = new Set([
  "p", "div", "section", "article", "aside", "blockquote", "ul", "ol", "dl", "li", "dt", "dd",
  "table", "thead", "tbody", "tfoot", "tr", "td", "th", "figure", "figcaption", "header",
  "footer", "main", "nav", "hgroup", "h1", "h2", "h3", "h4", "h5", "h6", "hr", "pre", "body", "address",
]);
export function isBlockName(name: string): boolean {
  return BLOCK_NAMES.has(name);
}

/** Note references and back-links are navigation, not text. */
function isNoise(el: HEl): boolean {
  if (el.name === "script" || el.name === "style" || el.name === "img" || el.name === "svg") return true;
  if (el.name === "a") {
    const t = epubTypes(el);
    if (t.includes("noteref") || t.includes("backlink") || t.includes("footnoteref")) return true;
  }
  return false;
}

/** Plain text of a node: whitespace collapsed, block boundaries become spaces. */
export function textOf(node: HNode): string {
  const parts: string[] = [];
  const walk = (n: HNode) => {
    if (n.t === "text") {
      parts.push(n.text);
      return;
    }
    if (isNoise(n)) return;
    if (n.name === "br") {
      parts.push(" ");
      return;
    }
    const block = isBlockName(n.name);
    if (block) parts.push(" ");
    for (const c of n.children) walk(c);
    if (block) parts.push(" ");
  };
  walk(node);
  return parts.join("").replace(/[\s ]+/g, " ").trim();
}

function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const INLINE_KEEP = new Set(["i", "em", "b", "strong", "sup", "sub", "small"]);
const STRUCT_KEEP = new Set([
  "ul", "ol", "li", "dl", "dt", "dd", "table", "thead", "tbody", "tfoot", "tr", "th", "td",
  "caption", "figure", "figcaption", "blockquote", "p",
]);

/** Cleaned HTML of a node's contents: no attributes, a short whitelist of tags. */
export function innerHtml(el: HEl, allowStructure: boolean): string {
  let out = "";
  for (const c of el.children) {
    if (c.t === "text") {
      out += escapeHtml(c.text.replace(/\s+/g, " "));
      continue;
    }
    if (isNoise(c)) continue;
    if (c.name === "br") {
      out += "<br>";
      continue;
    }
    const keep = INLINE_KEEP.has(c.name) || (allowStructure && STRUCT_KEEP.has(c.name));
    const inner = innerHtml(c, allowStructure);
    out += keep ? `<${c.name}>${inner}</${c.name}>` : inner;
  }
  return out.trim();
}
