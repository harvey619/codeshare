import * as Y from "yjs";

export type Tone = "plain" | "violet" | "cyan" | "amber";
/** One character on the board. The id is the one Yjs gave it, so it never changes as the text moves. */
export type Key = { id: string; ch: string; index: number; tone: Tone };
export type Cell = { col: number; row: number };

export const COLS = 8;

/** Wraps text into rows of keys by word. Returns a cell for every index, plus one for the end. */
export function layout(text: string, cols = COLS): Cell[] {
  const cells: Cell[] = [];
  let col = 0;
  let row = 0;
  for (const part of text.split(/( )/)) {
    if (part !== " " && col > 0 && col + part.length > cols) {
      col = 0;
      row++;
    }
    for (let i = 0; i < part.length; i++) {
      if (col >= cols && part !== " ") {
        col = 0;
        row++;
      }
      cells.push({ col, row });
      col++;
    }
  }
  cells.push({ col, row });
  return cells;
}

/** The single edit that turns one string into another, so typing keeps every other character's id. */
export function splice(from: string, to: string, caret = to.length) {
  const tail = to.length - caret;
  let end = 0;
  while (end < tail && end < from.length && from[from.length - 1 - end] === to[to.length - 1 - end]) end++;
  let start = 0;
  while (start < from.length - end && start < to.length - end && from[start] === to[start]) start++;
  return { index: start, remove: from.length - end - start, insert: to.slice(start, to.length - end) };
}

export function readKeys(text: Y.Text, tones: Map<number, Tone>): Key[] {
  const keys: Key[] = [];
  let index = 0;
  for (const ch of text.toString()) {
    const id = Y.createRelativePositionFromTypeIndex(text, index).item;
    if (id) keys.push({ id: `${id.client}-${id.clock}`, ch, index, tone: tones.get(id.client) ?? "plain" });
    index += ch.length;
  }
  return keys;
}

/** A copy of the document for each person, all starting from the same text. */
export function makeDocs(start: string, people: Tone[]) {
  const seed = new Y.Doc();
  seed.getText("t").insert(0, start);
  const update = Y.encodeStateAsUpdate(seed);
  const tones = new Map<number, Tone>();
  const docs = people.map((tone) => {
    const doc = new Y.Doc();
    Y.applyUpdate(doc, update, "sync");
    tones.set(doc.clientID, tone);
    return doc;
  });
  return { docs, tones };
}

export type RaceMode = "yjs" | "lww";
export type RaceStep = [Key[], Key[]];

/**
 * Two people edit "code" at the same moment: one adds "r" at the end, the other "de" at the front.
 * Returns what each screen shows right after typing, and again once the messages have crossed.
 */
export function race(mode: RaceMode): { start: RaceStep; typed: RaceStep; synced: RaceStep } {
  const { docs, tones } = makeDocs("code", ["violet", "cyan"]);
  const [a, b] = docs;
  const show = (): RaceStep => [readKeys(a.getText("t"), tones), readKeys(b.getText("t"), tones)];
  const start = show();
  a.getText("t").insert(4, "r");
  b.getText("t").insert(0, "de");
  const typed = show();
  if (mode === "yjs") {
    const [fromA, fromB] = [Y.encodeStateAsUpdate(a), Y.encodeStateAsUpdate(b)];
    Y.applyUpdate(a, fromB);
    Y.applyUpdate(b, fromA);
    return { start, typed, synced: show() };
  }
  // Last write wins sends the whole text, so each screen is replaced by the other's.
  // New ids: a snapshot carries no identity, every key on the screen is a new one.
  const replaced = (keys: Key[]) => keys.map((k) => ({ ...k, id: `lww-${k.id}` }));
  return { start, typed, synced: [replaced(typed[1]), replaced(typed[0])] };
}
