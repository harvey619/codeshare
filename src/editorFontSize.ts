import { Compartment, type Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";

// The text size is an editor theme, not a style on the wrapper: CodeMirror only measures its lines
// again when the theme changes, and on a short file the line numbers drift without that.
const size = new Compartment();
const themes = new Map<number, Extension>();

function themeFor(px: number): Extension {
  let theme = themes.get(px);
  if (!theme) themes.set(px, (theme = EditorView.theme({ "&": { fontSize: `${px}px` } })));
  return theme;
}

export const editorFontSize = (px: number): Extension => size.of(themeFor(px));

export function setEditorFontSize(view: EditorView | null | undefined, px: number) {
  view?.dispatch({ effects: size.reconfigure(themeFor(px)) });
}
