import { RangeSetBuilder } from "@codemirror/state";
import { Decoration, EditorView, ViewPlugin, WidgetType, type DecorationSet, type ViewUpdate } from "@codemirror/view";

const URL_RE = /https?:\/\/[^\s<>()"'`\]]+/g;

function trimUrl(raw: string): string {
  // Trim trailing punctuation like '.', ',', ';', ':' or unmatched ')'.
  let u = raw;
  while (u.length > 0 && /[.,;:!?]$/.test(u)) u = u.slice(0, -1);
  while (u.endsWith(")") && (u.match(/\(/g)?.length ?? 0) < (u.match(/\)/g)?.length ?? 0)) {
    u = u.slice(0, -1);
  }
  return u;
}

class OpenLinkWidget extends WidgetType {
  url: string;
  constructor(url: string) {
    super();
    this.url = url;
  }
  eq(other: OpenLinkWidget) {
    return other.url === this.url;
  }
  toDOM() {
    const a = document.createElement("a");
    a.className = "cm-link-open";
    a.href = this.url;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    a.textContent = "↗";
    a.title = `Open ${this.url}`;
    a.setAttribute("aria-label", `Open link ${this.url}`);
    // Prevent CodeMirror from stealing focus/selection before navigation.
    a.addEventListener("mousedown", (e) => e.stopPropagation());
    return a;
  }
  ignoreEvent() {
    return true;
  }
}

function buildDecorations(view: EditorView): DecorationSet {
  const builder = new RangeSetBuilder<Decoration>();
  for (const { from, to } of view.visibleRanges) {
    const text = view.state.doc.sliceString(from, to);
    URL_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = URL_RE.exec(text)) !== null) {
      const url = trimUrl(m[0]);
      if (!url) continue;
      const start = from + m.index;
      const end = start + url.length;
      builder.add(start, end, Decoration.mark({ class: "cm-clickable-url", attributes: { title: `Ctrl/Cmd + click or click ↗ to open ${url}` } }));
      builder.add(end, end, Decoration.widget({ widget: new OpenLinkWidget(url), side: 1 }));
    }
  }
  return builder.finish();
}

const linkPlugin = ViewPlugin.fromClass(
  class {
    decorations: DecorationSet;
    constructor(view: EditorView) {
      this.decorations = buildDecorations(view);
    }
    update(update: ViewUpdate) {
      if (update.docChanged || update.viewportChanged) {
        this.decorations = buildDecorations(update.view);
      }
    }
  },
  { decorations: (v) => v.decorations },
);

const ctrlClickOpen = EditorView.domEventHandlers({
  mousedown(event, view) {
    if (!event.metaKey && !event.ctrlKey) return false;
    const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
    if (pos == null) return false;
    const line = view.state.doc.lineAt(pos);
    URL_RE.lastIndex = 0;
    let m: RegExpExecArray | null;
    while ((m = URL_RE.exec(line.text)) !== null) {
      const url = trimUrl(m[0]);
      const start = line.from + m.index;
      const end = start + url.length;
      if (pos >= start && pos <= end) {
        event.preventDefault();
        window.open(url, "_blank", "noopener,noreferrer");
        return true;
      }
    }
    return false;
  },
});

export function clickableLinks() {
  return [linkPlugin, ctrlClickOpen];
}
