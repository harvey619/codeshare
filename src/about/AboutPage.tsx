import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { randomRoomName } from "../../shared/limits";
import KeyBoard from "./KeyBoard";
import { race, type Key, type RaceMode } from "./keys";
import { MAX_CHARS, useLiveDemo } from "./live";
import "./about.css";

const HIGHLIGHTS = [
  ["Everyone types at once", "Named cursors show who is where, and a room holds up to 10 files as tabs."],
  ["Pass things around", "Share prompts to try in an AI, pictures and files up to 100 MB. Drop one in and the whole room has it, ready to copy or download."],
  ["Code runs right there", "Run Python, JavaScript and C++, or open a live preview of an HTML page with the room’s own CSS and JS."],
  ["An AI you can ask", "Press Explain and it walks through the code in plain English and points out likely mistakes. Then ask it your own questions, like why a loop skips the first item."],
  ["Made for teaching", "Ask the class to follow you through the code, let students raise a hand, or share a view-only link."],
  ["Nothing to set up or clean up", "No accounts, and rooms delete themselves 2 weeks after the last edit. Install it as an app if you want it on your desktop."],
];

export default function AboutPage() {
  useEffect(() => {
    document.title = "About · harveys";
  }, []);

  return (
    <main className="about">
      <section className="about-hero">
        <div className="about-intro">
          <h1><span>Share a link, </span><span>code together live.</span></h1>
          <p className="about-lead">
            harveys is one place for a small coding class to share code, prompts and files. Open a link and you’re in,
            typing with everyone else.
          </p>
          <div className="about-actions">
            <button className="btn primary big" onClick={() => { location.href = `/${randomRoomName()}`; }}>Try it</button>
            <a className="btn big" href="/tools">See the tools</a>
          </div>
          <p className="about-by">Built by Harvey Singh</p>
        </div>
        <LiveDemo />
      </section>

      <section className="about-highlights" aria-label="Highlights">
        {HIGHLIGHTS.map(([title, body]) => (
          <div key={title}>
            <h2>{title}</h2>
            <p>{body}</p>
          </div>
        ))}
      </section>

      <section className="about-how">
        <h2>How it works</h2>
        <RaceDemo />
        <div className="about-notes">
          <div>
            <h3>Every room is its own small server</h3>
            <p>
              Each room is one Cloudflare Durable Object. It holds the live connections and stores that room’s text,
              history and files. It sleeps when idle.
            </p>
          </div>
          <div>
            <h3>Code runs in a sandbox</h3>
            <p>
              Programs run inside a locked-down frame in your own browser, not on the server. Stop ends one that
              won’t finish.
            </p>
          </div>
        </div>
      </section>

      <footer className="about-links">
        <a href="https://github.com/harvey619/codeshare">codeshare on GitHub</a>
        <a href="https://hk.harveycodes.com">hk.harveycodes.com</a>
        <a href="https://preface.harveycodes.com">preface.harveycodes.com</a>
      </footer>
    </main>
  );
}

function LiveDemo() {
  const { text, keys, carets, you, type, moveCaret, replay } = useLiveDemo();
  const [focused, setFocused] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  // Someone else's letter can land before yours, so put the real caret back where it belongs.
  useLayoutEffect(() => {
    const el = input.current;
    if (el && document.activeElement === el && el.selectionStart === el.selectionEnd && el.selectionStart !== you) {
      el.setSelectionRange(you, you);
    }
  }, [text, you]);

  return (
    <div className="about-demo">
      <KeyBoard
        keys={keys}
        text={text}
        carets={focused ? [...carets, { tone: "amber", name: "You", index: you }] : carets}
      />
      <div className="about-try">
        <label htmlFor="about-type">Type with them</label>
        <input
          id="about-type"
          ref={input}
          value={text}
          maxLength={MAX_CHARS}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          onChange={(e) => type(e.target.value, e.target.selectionStart ?? e.target.value.length)}
          onSelect={(e) => {
            const el = e.currentTarget;
            if (el.selectionStart === el.selectionEnd && el.selectionStart !== you) moveCaret(el.selectionStart ?? 0);
          }}
        />
        <button className="btn" onClick={replay}>Replay</button>
      </div>
    </div>
  );
}

const word = (keys: Key[]) => keys.map((k) => k.ch).join("");

function RaceDemo() {
  const [mode, setMode] = useState<RaceMode>("yjs");
  const [run, setRun] = useState(0);
  const [phase, setPhase] = useState<"start" | "typed" | "synced">("synced");
  // A new run gets new documents, so its keys drop in fresh.
  const result = useMemo(() => ({ run, ...race(mode) }), [mode, run]);
  const screens = result[phase];

  useEffect(() => {
    if (run === 0) return;
    const timers = [
      setTimeout(() => setPhase("typed"), 700),
      setTimeout(() => setPhase("synced"), 1700),
    ];
    return () => timers.forEach(clearTimeout);
  }, [run]);

  function play(next: RaceMode) {
    setMode(next);
    setPhase("start");
    setRun((r) => r + 1);
  }

  const outcome = {
    start: "Both screens say “code”.",
    typed: "At the same moment, Otter adds “r” and Panda adds “de”.",
    synced:
      mode === "yjs"
        ? "Both edits survive, and both screens say “decoder”."
        : "Each screen replaced its own text with the other’s. Now they disagree, and each has lost its own edit.",
  }[phase];

  return (
    <div className="race">
      <div className="race-copy">
        <h3>Two people can type at the same moment</h3>
        <p>
          The first version sent the whole text on every keystroke, and the last one to arrive won. Now each
          character has its own permanent ID, using a library called Yjs, so edits merge in any order.
        </p>
        <div className="seg" role="group" aria-label="Sync method">
          <button className={mode === "lww" ? "active" : ""} aria-pressed={mode === "lww"} onClick={() => play("lww")}>
            Last one wins
          </button>
          <button className={mode === "yjs" ? "active" : ""} aria-pressed={mode === "yjs"} onClick={() => play("yjs")}>
            Yjs
          </button>
        </div>
        <button className="btn" onClick={() => play(mode)}>Type at the same time</button>
      </div>
      <div className="race-screens">
        {screens.map((keys, i) => (
          <figure key={i} data-text={word(keys)}>
            <figcaption>{i === 0 ? "Otter’s screen" : "Panda’s screen"}</figcaption>
            <KeyBoard keys={keys} text={word(keys)} />
          </figure>
        ))}
      </div>
      <p className="race-outcome" role="status">{outcome}</p>
    </div>
  );
}
