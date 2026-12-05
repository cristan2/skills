// What the Abridged level has to summarize in a passage, after the content rules.
import type { Block, BookChapter } from "./extract.ts";
import type { RuleAction, Settings } from "./settings.ts";
import { blockNumber, parseRange, rangeString } from "./util.ts";

export interface PlanPassage {
  id: string;
  sectionTitle?: string;
  range: string;
  groups: string[];
  topicLabel?: string;
}
export interface PlanChapter {
  id: string;
  title: string;
  part?: string;
  skippable: boolean;
  skippableReason?: string;
  passages: PlanPassage[];
}

/** One thing Abridged covers: a paragraph, a paragraph group, or another kept block. */
export interface AbridgedItem {
  /** The block range: `c02-p0007` or `c02-p0004..p0005`. This is the id the model answers with. */
  id: string;
  blocks: Block[];
  /** `model`: the model writes the sentence. `verbatim`: kept as is by a content rule. */
  mode: "model" | "verbatim";
  /** The source text: the blocks' text joined by a line break. */
  text: string;
}

export interface DroppedBlock {
  id: string;
  type: string;
  reason: string;
}

/** What a content rule says about a block. Paragraphs, sidebars and headings have no rule. */
export function ruleOf(block: Block, settings: Settings): RuleAction | "text" | "heading" {
  if (block.type === "heading") return "heading";
  if (block.type === "paragraph" || block.type === "sidebar") return "text";
  const action = settings.contentRules[block.type] ?? "paraphrase";
  // A figure is only ever its caption; without a caption it is dropped whatever the rule says.
  if (block.type === "figure" && !block.text.trim()) return "drop";
  return action;
}

export function passageBlocks(chapter: BookChapter, passage: PlanPassage): Block[] {
  const r = parseRange(passage.range);
  if (!r) throw new Error("Bad passage range " + passage.range);
  return chapter.blocks.filter((b) => {
    const n = blockNumber(b.id);
    return n >= r.from && n <= r.to;
  });
}

export function abridgedItems(
  chapter: BookChapter,
  passage: PlanPassage,
  settings: Settings,
): { items: AbridgedItem[]; dropped: DroppedBlock[] } {
  const blocks = passageBlocks(chapter, passage);
  const groupEnd = new Map<number, number>();
  for (const g of passage.groups) {
    const r = parseRange(g);
    if (r) groupEnd.set(r.from, r.to);
  }
  const items: AbridgedItem[] = [];
  const dropped: DroppedBlock[] = [];
  let i = 0;
  while (i < blocks.length) {
    const b = blocks[i] as Block;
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
export function originalText(blocks: Block[], settings: Settings): string {
  const parts: string[] = [];
  for (const b of blocks) {
    const rule = ruleOf(b, settings);
    if (rule === "drop") continue;
    if (rule === "heading") parts.push("## " + b.text);
    else parts.push(b.text);
  }
  return parts.join("\n\n");
}

export function allText(blocks: Block[]): string {
  return blocks.map((b) => b.text).join("\n");
}
