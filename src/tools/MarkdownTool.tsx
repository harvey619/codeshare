import { useMemo, useRef, useState } from "react";
import { marked } from "marked";
import DOMPurify from "dompurify";
import { CopyButton } from "./shared";
import { downloadBlob, useStored } from "./util";
import { openCodeInRoom } from "./handoff";

const SAMPLE = `# Lesson 3: Loops

A **loop** repeats code. Use one when you'd otherwise copy and paste.

## Example

\`\`\`python
for i in range(3):
    print("Hello", i)
\`\`\`

## Remember

1. \`range(3)\` gives 0, 1, 2
2. Indent the lines you want repeated

| Loop | Use it when |
|------|-------------|
| for | you know how many times |
| while | you repeat until something changes |

> Tip: read the loop out loud, "for each i in…"
`;

export default function MarkdownTool() {
  const [text, setText] = useStored("tools.markdown", SAMPLE);
  const [dragging, setDragging] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const html = useMemo(() => DOMPurify.sanitize(marked.parse(text, { async: false, gfm: true, breaks: true })), [text]);

  const words = useMemo(() => (text.trim() ? text.trim().split(/\s+/).length : 0), [text]);
  const readMin = Math.max(1, Math.round(words / 200));

  function insert(before: string, after = "", placeholder = "text") {
    const el = area.current;
    if (!el) return;
    const start = el.selectionStart;
    const end = el.selectionEnd;
    const selected = text.slice(start, end) || placeholder;
    const next = text.slice(0, start) + before + selected + after + text.slice(end);
    setText(next);
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + before.length, start + before.length + selected.length);
    }, 0);
  }

  async function loadFile(file: File | undefined) {
    if (!file) return;
    setText(await file.text());
  }

  return (
    <div className="stack md">
      <div className="json-bar no-print">
        <button className="btn primary" onClick={() => window.print()}>Save as PDF</button>
        <CopyButton text={html} label="Copy HTML" className="btn" />
        <button className="btn" onClick={() => downloadBlob(new Blob([text], { type: "text/markdown" }), "notes.md")}>Save .md</button>
        <button className="btn" onClick={() => fileInput.current?.click()}>Open .md</button>
        <input ref={fileInput} type="file" accept=".md,.markdown,text/markdown,text/plain" hidden onChange={(e) => { loadFile(e.target.files?.[0]); e.target.value = ""; }} />
        <button className="btn" onClick={() => openCodeInRoom("notes.md", text)}>Open in room</button>
        <button className="btn" onClick={() => confirm("Replace your text with the example?") && setText(SAMPLE)}>Example</button>
        <span className="side-note">{words} words · {text.length} chars · ~{readMin} min read</span>
      </div>
      <div className="json-bar no-print">
        <button className="btn small" onClick={() => insert("## ", "", "Heading")}>H2</button>
        <button className="btn small" onClick={() => insert("**", "**", "bold")}><strong>B</strong></button>
        <button className="btn small" onClick={() => insert("_", "_", "italic")}><em>I</em></button>
        <button className="btn small" onClick={() => insert("`", "`", "code")}>Code</button>
        <button className="btn small" onClick={() => insert("\n```python\n", "\n```\n", "print('hi')")}>Code block</button>
        <button className="btn small" onClick={() => insert("\n| Col 1 | Col 2 |\n|-------|-------|\n| A     | B     |\n", "", "")}>Table</button>
        <span className="side-note">Drop a .md file onto the editor to open it.</span>
      </div>
      <div className="md-split">
        <textarea
          ref={area}
          className={`code-area no-print${dragging ? " drop-over" : ""}`}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => { e.preventDefault(); setDragging(false); loadFile(e.dataTransfer.files[0]); }}
          spellCheck
          aria-label="Markdown"
        />
        <article className="md-preview" aria-label="Preview" dangerouslySetInnerHTML={{ __html: html }} />
      </div>
    </div>
  );
}
