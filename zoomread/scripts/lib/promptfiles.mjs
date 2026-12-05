// Loading prompt files from the skill's prompts/ folder, with a fingerprint for each.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { sha256, skillRoot } from "./util.mjs";

export function loadPrompt(rel        )         {
  return readFileSync(join(skillRoot(), "prompts", rel), "utf8");
}

export function fingerprint(text        )         {
  return sha256(text).slice(0, 12);
}

/** Replaces `{{name}}` placeholders. A placeholder with no value is an error, not silence. */
export function fill(template        , vars                                 )         {
  return template.replace(/\{\{(\w+)\}\}/g, (_m, key        ) => {
    if (!(key in vars)) throw new Error(`Prompt placeholder {{${key}}} has no value.`);
    return String(vars[key]);
  });
}
