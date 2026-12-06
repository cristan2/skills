# Skills

One self-contained folder per skill. Each folder carries its own code, prompts and docs, plus a `CLAUDE.md` with that skill's full context; nothing is shared between folders. Read the skill's `CLAUDE.md` before working in its folder.

| Folder | Skill |
|---|---|
| `zoomread/` | Four-level fast reading of a non-fiction EPUB (Essence, Digest, Abridged, Original). |

- Prefix commit subjects with the skill's folder name (`zoomread: ...`); keep each commit to one skill.
- `library/` holds generated book data and `.claude/` is the junction that installs the skills. Both are git-ignored; never commit them.
