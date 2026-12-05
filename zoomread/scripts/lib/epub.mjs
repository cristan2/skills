// Reads the package structure of an EPUB: metadata, spine, table of contents, landmarks.
import { posix } from "node:path";
import {
  attr,
  byName,
  elChildren,
  epubTypes,
  findAll,
  findFirst,
  parseHtml,
  textOf,
} from "./html.mjs";
                                     
import { openZip } from "./zip.mjs";

                           
                
                                                     
               
                   
                       
                                                                       
                        
 

                           
               
                                                                                      
                      
                 
 

                              
                
                 
                   
                                    
                  
                    
                                                               
 

function resolveHref(base        , href        )                                     {
  const [file, frag = ""] = href.split("#");
  const decoded = safeDecode(file ?? "");
  const dir = posix.dirname(base);
  return { path: posix.normalize(posix.join(dir === "." ? "" : dir, decoded)), fragment: safeDecode(frag) };
}

function safeDecode(s        )         {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function firstText(root     , name        )         {
  const e = findFirst(root, (x) => x.name === name);
  return e ? textOf(e) : "";
}

export function openEpub(path        )                                        {
  const zip = openZip(path);
  const issues                        = [];
  const text = (name        )         => {
    const e = zip.entries.get(name);
    if (!e) throw new Error("Missing in EPUB: " + name);
    return e.read().toString("utf8");
  };

  const container = parseHtml(text("META-INF/container.xml"));
  const rootfile = findFirst(container, (e) => e.name === "rootfile");
  const opfPath = rootfile ? attr(rootfile, "full-path") : "";
  if (!opfPath) throw new Error("This is not a valid EPUB: container.xml names no package file.");
  const opf = parseHtml(text(opfPath));

  const title = firstText(opf, "dc:title") || "Untitled";
  const author = firstText(opf, "dc:creator");
  const language = firstText(opf, "dc:language");

  const manifest = new Map                                                       ();
  for (const item of byName(opf, "item")) {
    manifest.set(attr(item, "id"), {
      href: attr(item, "href"),
      type: attr(item, "media-type"),
      props: attr(item, "properties"),
    });
  }

  // Spine
  const spinePaths           = [];
  for (const ref of byName(opf, "itemref")) {
    const item = manifest.get(attr(ref, "idref"));
    if (!item) continue;
    if (!/html|xml/.test(item.type) || /ncx/.test(item.type)) continue;
    spinePaths.push(resolveHref(opfPath, item.href).path);
  }

  // Navigation document (EPUB 3) or NCX (EPUB 2)
  let toc             = [];
  let tocSource                           = "none";
  const landmarkByPath = new Map                  ();

  const navItem = [...manifest.values()].find((m) => m.props.split(/\s+/).includes("nav"));
  if (navItem) {
    const navPath = resolveHref(opfPath, navItem.href).path;
    try {
      const navDoc = parseHtml(text(navPath));
      const navs = byName(navDoc, "nav");
      const tocNav = navs.find((n) => epubTypes(n).includes("toc")) ?? navs[0];
      if (tocNav) {
        const ol = findFirst(tocNav, (e) => e.name === "ol");
        if (ol) toc = parseNavList(ol, navPath);
      }
      const landNav = navs.find((n) => epubTypes(n).includes("landmarks"));
      if (landNav) {
        for (const a of byName(landNav, "a")) {
          const types = epubTypes(a);
          if (!types.length) continue;
          const p = resolveHref(navPath, attr(a, "href")).path;
          landmarkByPath.set(p, [...(landmarkByPath.get(p) ?? []), ...types]);
        }
      }
      if (toc.length) tocSource = "nav";
    } catch (e) {
      issues.push({ severity: "warning", message: "The navigation document could not be read: " + (e         ).message });
    }
  }
  if (!toc.length) {
    const ncxItem = [...manifest.values()].find((m) => /ncx/.test(m.type));
    if (ncxItem) {
      const ncxPath = resolveHref(opfPath, ncxItem.href).path;
      try {
        const ncx = parseHtml(text(ncxPath));
        const navMap = findFirst(ncx, (e) => e.name === "navmap");
        if (navMap) toc = parseNcx(navMap, ncxPath);
        if (toc.length) tocSource = "ncx";
      } catch (e) {
        issues.push({ severity: "warning", message: "The NCX could not be read: " + (e         ).message });
      }
    }
  }

  const spine             = spinePaths.map((p) => ({
    path: p,
    landmarks: landmarkByPath.get(p) ?? [],
    read: () => {
      const e = zip.entries.get(p);
      if (!e) throw new Error("Missing content document: " + p);
      return e.read().toString("utf8");
    },
  }));

  return { title, author, language, tocSource, toc, spine, issues, sourceBytes: zip.buffer };
}

function parseNavList(ol     , navPath        )             {
  const out             = [];
  for (const li of elChildren(ol).filter((e) => e.name === "li")) {
    const a = elChildren(li).find((e) => e.name === "a" || e.name === "span");
    const sub = elChildren(li).find((e) => e.name === "ol");
    const title = a ? textOf(a) : "";
    const href = a && a.name === "a" ? attr(a, "href") : "";
    const children = sub ? parseNavList(sub, navPath) : [];
    if (href) {
      const r = resolveHref(navPath, href);
      out.push({ title, path: r.path, fragment: r.fragment, children });
    } else if (children.length) {
      // A heading-only entry (a Part): point it at its first child.
      out.push({ title, path: children[0] .path, fragment: children[0] .fragment, children, headingOnly: true });
    }
  }
  return out;
}

function parseNcx(parent     , ncxPath        )             {
  const out             = [];
  for (const np of elChildren(parent).filter((e) => e.name === "navpoint")) {
    const label = findFirst(np, (e) => e.name === "navlabel");
    const content = elChildren(np).find((e) => e.name === "content");
    const r = resolveHref(ncxPath, content ? attr(content, "src") : "");
    out.push({
      title: label ? textOf(label) : "",
      path: r.path,
      fragment: r.fragment,
      children: parseNcx(np, ncxPath),
    });
  }
  return out;
}

/** All `epub:type` values on the document's body and on its top-level sections. */
export function documentTypes(root     )           {
  const body = findFirst(root, (e) => e.name === "body");
  if (!body) return [];
  const out = [...epubTypes(body)];
  for (const s of findAll(body, (e) => e.name === "section" || e.name === "div" || e.name === "article").slice(0, 3)) {
    out.push(...epubTypes(s));
  }
  return out;
}
