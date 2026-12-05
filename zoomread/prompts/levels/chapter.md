## Your task: one chapter

The source below is the whole chapter, split into its passages. Each passage lists its items in order, each with its id in square brackets. An item is one paragraph, or one group of very short paragraphs that you treat as a single paragraph. Items marked "kept as is" (tables, figure captions) get no Abridged entry, but they are part of the passage's text.

Write, in this order:

1. **Abridged**: one entry for every item not kept as is, in every passage, using the item's id exactly as given, and no other ids.
2. **Digest**: one for every passage. It reads that passage's Abridged entries, checked against the passage's text. Each sentence says which items of the passage it draws on, in `from`, by item id.
3. **Essence**: one for the chapter. It reads the Digests, checked against the chapter's text. Each sentence says which passages it draws on, in `from`, by passage id.

Use only ids that appear in the source, and give every Digest and Essence sentence at least one.

## Answer format

```
{
  "abridged": [ {"id": "<item id>", "text": "<the entry>"} ],
  "digest": [ {"passage": "<passage id>", "sentences": [ {"text": "<one sentence>", "from": ["<item id>"]} ]} ],
  "essence": [ {"text": "<one sentence>", "from": ["<passage id>"]} ]
}
```
