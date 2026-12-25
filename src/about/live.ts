import { useEffect, useRef, useState } from "react";
import * as Y from "yjs";
import { makeDocs, readKeys, splice, type Key, type Tone } from "./keys";

export const MAX_CHARS = 28;
const LATENCY_MS = 70;
const STROKE_MS = 130;

/** Where each person starts in "code", and what they type. */
const SCRIPT = [
  { tone: "violet", name: "Otter", at: 0, text: "let's " },
  { tone: "cyan", name: "Panda", at: 4, text: " together" },
] as const;

export type Caret = { tone: Tone; name: string; index: number };
type Snapshot = { text: string; keys: Key[]; carets: Caret[]; you: number };

const EMPTY: Snapshot = { text: "", keys: [], carets: [], you: 0 };

/**
 * The hero demo: Otter, Panda and the visitor each have their own Yjs document in this tab, and
 * updates travel between them after a short delay. Nothing touches the network.
 */
function startDemo(onChange: (s: Snapshot) => void, instant: boolean) {
  const { docs, tones } = makeDocs("code", ["violet", "cyan", "amber"]);
  const texts = docs.map((d) => d.getText("t"));
  const you = docs[2];
  const timers = new Set<number>();
  const later = (ms: number, fn: () => void) => {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  };
  // Carets stick to the character on their left, so they move with the text like real ones.
  const pin = (i: number, index: number) => Y.createRelativePositionFromTypeIndex(texts[i], index, -1);
  const find = (i: number, pos: Y.RelativePosition) => Y.createAbsolutePositionFromRelativePosition(pos, docs[i])?.index;
  const carets = [pin(0, SCRIPT[0].at), pin(1, SCRIPT[1].at), pin(2, 4)];

  const publish = () =>
    onChange({
      text: texts[2].toString(),
      keys: readKeys(texts[2], tones),
      carets: SCRIPT.flatMap((p, i) => {
        const index = find(2, carets[i]);
        return index === undefined ? [] : [{ tone: p.tone, name: p.name, index }];
      }),
      you: find(2, carets[2]) ?? 0,
    });

  docs.forEach((doc, from) =>
    doc.on("update", (update: Uint8Array, origin: unknown) => {
      if (origin === "sync") return;
      const deliver = () => {
        docs.forEach((d, to) => to !== from && Y.applyUpdate(d, update, "sync"));
        publish();
      };
      if (instant) deliver();
      else later(LATENCY_MS, deliver);
    }),
  );

  SCRIPT.forEach((p, i) =>
    [...p.text].forEach((ch, n) => {
      const stroke = () => {
        const index = find(i, carets[i]) ?? 0;
        texts[i].insert(index, ch);
        carets[i] = pin(i, index + 1);
      };
      if (instant) stroke();
      else later(900 + n * STROKE_MS + i * 60, stroke);
    }),
  );
  publish();

  return {
    type(next: string, caret: number) {
      const edit = splice(texts[2].toString(), next, caret);
      you.transact(() => {
        texts[2].delete(edit.index, edit.remove);
        texts[2].insert(edit.index, edit.insert);
      });
      carets[2] = pin(2, caret);
      publish();
    },
    moveCaret(index: number) {
      carets[2] = pin(2, index);
      publish();
    },
    stop() {
      timers.forEach((id) => clearTimeout(id));
      docs.forEach((d) => d.destroy());
    },
  };
}

export function useLiveDemo() {
  const [state, setState] = useState(EMPTY);
  const [round, setRound] = useState(0);
  const demo = useRef<ReturnType<typeof startDemo> | null>(null);

  useEffect(() => {
    const d = startDemo(setState, matchMedia("(prefers-reduced-motion: reduce)").matches);
    demo.current = d;
    return () => d.stop();
  }, [round]);

  return {
    ...state,
    type: (next: string, caret: number) => demo.current?.type(next, caret),
    moveCaret: (index: number) => demo.current?.moveCaret(index),
    replay: () => setRound((r) => r + 1),
  };
}
