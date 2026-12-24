// 5 popular code editor themes built directly with CodeMirror 6 (zero extra dependencies),
// plus "auto" which follows the site's light/dark toggle.
import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { tags as t } from "@lezer/highlight";
import { oneDark } from "@codemirror/theme-one-dark";

export type EditorThemeId = "auto" | "one-dark" | "dracula" | "tokyo-night" | "catppuccin" | "github-light";

export const EDITOR_THEMES: { id: EditorThemeId; label: string }[] = [
  { id: "auto", label: "Auto (Site)" },
  { id: "one-dark", label: "One Dark" },
  { id: "dracula", label: "Dracula" },
  { id: "tokyo-night", label: "Tokyo Night" },
  { id: "catppuccin", label: "Catppuccin Mocha" },
  { id: "github-light", label: "GitHub Light" },
];

type Palette = {
  dark: boolean;
  bg: string;
  fg: string;
  gutterBg: string;
  gutterFg: string;
  activeLine: string;
  selection: string;
  cursor: string;
  comment: string;
  keyword: string;
  fn: string;
  str: string;
  num: string;
  type: string;
  tag: string;
  attr: string;
  prop: string;
  op: string;
};

function makeTheme(p: Palette): Extension {
  const ui = EditorView.theme(
    {
      "&": { backgroundColor: p.bg, color: p.fg },
      ".cm-content": { caretColor: p.cursor },
      ".cm-cursor, .cm-dropCursor": { borderLeftColor: p.cursor },
      "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": {
        backgroundColor: p.selection,
      },
      ".cm-activeLine": { backgroundColor: p.activeLine },
      ".cm-activeLineGutter": { backgroundColor: p.activeLine, color: p.fg },
      ".cm-gutters": {
        backgroundColor: p.gutterBg,
        color: p.gutterFg,
        borderRight: `1px solid ${p.activeLine}`,
      },
      ".cm-matchingBracket": { backgroundColor: p.selection, outline: `1px solid ${p.cursor}` },
    },
    { dark: p.dark },
  );

  const highlight = HighlightStyle.define([
    { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: p.comment, fontStyle: "italic" },
    { tag: [t.keyword, t.controlKeyword, t.definitionKeyword, t.moduleKeyword, t.modifier], color: p.keyword },
    { tag: [t.function(t.variableName), t.function(t.propertyName), t.labelName], color: p.fn },
    { tag: [t.string, t.special(t.string), t.regexp], color: p.str },
    { tag: [t.number, t.integer, t.float, t.bool, t.null, t.atom], color: p.num },
    { tag: [t.typeName, t.className, t.namespace], color: p.type },
    { tag: [t.tagName, t.angleBracket], color: p.tag },
    { tag: [t.attributeName], color: p.attr },
    { tag: [t.propertyName], color: p.prop },
    { tag: [t.operator, t.punctuation, t.separator], color: p.op },
    { tag: [t.variableName], color: p.fg },
    { tag: [t.heading], color: p.fn, fontWeight: "bold" },
    { tag: [t.strong], fontWeight: "bold" },
    { tag: [t.emphasis], fontStyle: "italic" },
  ]);

  return [ui, syntaxHighlighting(highlight)];
}

const DRACULA = makeTheme({
  dark: true,
  bg: "#282a36",
  fg: "#f8f8f2",
  gutterBg: "#282a36",
  gutterFg: "#6272a4",
  activeLine: "#343746",
  selection: "#44475a",
  cursor: "#f8f8f2",
  comment: "#6272a4",
  keyword: "#ff79c6",
  fn: "#50fa7b",
  str: "#f1fa8c",
  num: "#bd93f9",
  type: "#8be9fd",
  tag: "#ff79c6",
  attr: "#50fa7b",
  prop: "#8be9fd",
  op: "#ff79c6",
});

const TOKYO_NIGHT = makeTheme({
  dark: true,
  bg: "#1a1b26",
  fg: "#c0caf5",
  gutterBg: "#1a1b26",
  gutterFg: "#565f89",
  activeLine: "#24283b",
  selection: "#33467c",
  cursor: "#c0caf5",
  comment: "#565f89",
  keyword: "#bb9af7",
  fn: "#7aa2f7",
  str: "#9ece6a",
  num: "#ff9e64",
  type: "#2ac3de",
  tag: "#f7768e",
  attr: "#bb9af7",
  prop: "#73daca",
  op: "#89ddff",
});

const CATPPUCCIN = makeTheme({
  dark: true,
  bg: "#1e1e2e",
  fg: "#cdd6f4",
  gutterBg: "#1e1e2e",
  gutterFg: "#6c7086",
  activeLine: "#2a2b3d",
  selection: "#45475a",
  cursor: "#f5e0dc",
  comment: "#6c7086",
  keyword: "#cba6f7",
  fn: "#89b4fa",
  str: "#a6e3a1",
  num: "#fab387",
  type: "#f9e2af",
  tag: "#89b4fa",
  attr: "#f9e2af",
  prop: "#94e2d5",
  op: "#89dceb",
});

const GITHUB_LIGHT = makeTheme({
  dark: false,
  bg: "#ffffff",
  fg: "#1f2328",
  gutterBg: "#f6f8fa",
  gutterFg: "#6e7781",
  activeLine: "#f6f8fa",
  selection: "#b6e3ff",
  cursor: "#0969da",
  comment: "#6e7781",
  keyword: "#cf222e",
  fn: "#8250df",
  str: "#0a3069",
  num: "#0550ae",
  type: "#953800",
  tag: "#116329",
  attr: "#0550ae",
  prop: "#0550ae",
  op: "#cf222e",
});

export function editorThemeExtension(id: EditorThemeId, siteDark: boolean): Extension {
  if (id === "auto") return siteDark ? oneDark : GITHUB_LIGHT;
  if (id === "one-dark") return oneDark;
  if (id === "dracula") return DRACULA;
  if (id === "tokyo-night") return TOKYO_NIGHT;
  if (id === "catppuccin") return CATPPUCCIN;
  return GITHUB_LIGHT;
}

export function isValidEditorTheme(v: string): v is EditorThemeId {
  return EDITOR_THEMES.some((t) => t.id === v);
}
