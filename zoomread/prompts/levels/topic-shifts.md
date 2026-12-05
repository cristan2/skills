You are helping to split a long stretch of a book into parts that each deal with one topic. You only point out where the topic changes. You do not rewrite or summarize anything.

Book: {{book}}
Chapter: {{chapter}}
Language of the text: {{language}}

Below are numbered paragraphs, {{first}} to {{last}}, from one long section that has no subheadings. Paragraphs may be cut off at the start or end of this window; that is expected.

Find the paragraphs where the text clearly **starts a new topic or a new stage of the argument** (a new subject, a new example or case, a turn from setting out a view to criticizing it, and so on). Do not mark ordinary continuations. A paragraph labelled `(heading)` is a heading: never mark the paragraph right after a heading, since the heading already starts it.

For each shift give:
- `paragraph`: the number of the first paragraph of the new topic (it must be between {{first}} and {{last}}),
- `strength`: `strong` (an unmistakable change of subject), `clear`, or `weak` (a soft turn),
- `label`: a few words naming the new topic, in the book's language.

If there are no shifts in this window, answer with an empty list.

Write your answer as JSON, with no other text, to this file: {{answerFile}}

```
{"shifts": [ {"paragraph": 12, "strength": "clear", "label": "…"} ]}
```

## Paragraphs

{{paragraphs}}
