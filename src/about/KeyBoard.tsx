import { Fragment, type CSSProperties } from "react";
import { layout, type Key } from "./keys";
import type { Caret } from "./live";

const at = (col: number, row: number, z: number) => ({ "--c": col, "--r": row, zIndex: z }) as CSSProperties;

/**
 * Text drawn as keycaps. The caps are renders of one blank key; the letter is real text, skewed onto
 * the key's top face. That only lines up because the render used an orthographic camera.
 */
export default function KeyBoard({ keys, text, carets = [] }: { keys: Key[]; text: string; carets?: Caret[] }) {
  const cells = layout(text);
  const rows = cells[cells.length - 1].row + 1;
  // Nearer keys cover farther ones: lower rows first, then further left.
  const depth = (col: number, row: number) => 40 + row * 40 - col * 2;

  return (
    <div className="kb" aria-hidden="true">
      <div className="kb-board" style={{ "--rows": rows } as CSSProperties}>
        {keys.map((k) => {
          const { col, row } = cells[k.index];
          if (k.ch === " ") return null;
          return (
            <Fragment key={k.id}>
              <span className={`kb-at kb-${k.tone}`} style={at(col, row, 1)}><i className="kb-shadow" /></span>
              <span className={`kb-at kb-${k.tone}`} style={at(col, row, depth(col, row))}>
                <span className="kb-key"><b>{k.ch}</b></span>
              </span>
            </Fragment>
          );
        })}
        {carets.map((c) => {
          // Just after the character on its left, even when the next word has wrapped to a new row.
          const left = cells[c.index - 1];
          const col = left ? left.col + 1 : 0;
          const row = left ? left.row : 0;
          return (
            <span
              key={c.name}
              className={`kb-at kb-caret kb-${c.tone}${col > 5 ? " kb-flip" : ""}`}
              style={at(col - 0.5, row, depth(col, row) + 1)}
            >
              <i /><em>{c.name}</em>
            </span>
          );
        })}
      </div>
    </div>
  );
}
