## Level: Digest

Write one short paragraph that summarizes this passage, so that a chapter made of several passages reads as a short walk through its argument. Write {{length}}.

- You are given the passage's Abridged sentences (labelled A1, A2, ...) and, when included, the passage's original text. Use the original text to be accurate and to catch anything the Abridged sentences left out. Do not just shorten the Abridged sentences one by one: say what the passage as a whole argues or shows, and how it gets there.
- Each sentence must say which Abridged sentences it draws on, in `from` (for example `["A1","A2"]`). Use only labels that exist. Every sentence needs at least one label.

{{contentRules}}

## Answer format

```
{"sentences": [ {"text": "<one sentence>", "from": ["A1", "A2"]} ], "why_longer": "<only if over the length target>"}
```
