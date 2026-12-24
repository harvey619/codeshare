import { useEffect, useRef, useState } from "react";
import { formatTime, parseNames, pickNext } from "./picker";

const NAMES_KEY = "tools.picker.names";
const PRESETS = [1, 3, 5, 10];

function load(key: string) {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}
function save(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // private mode or storage blocked: the list just won't be remembered
  }
}

function beep() {
  try {
    const ctx = new AudioContext();
    [0, 0.35, 0.7].forEach((t) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.25, ctx.currentTime + t);
      gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.3);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + t);
      osc.stop(ctx.currentTime + t + 0.3);
    });
    setTimeout(() => ctx.close(), 1500);
  } catch {
    // no audio available
  }
}

const reducedMotion = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export default function PickerTool() {
  const [text, setText] = useState(() => load(NAMES_KEY));
  const names = parseNames(text);
  const [picked, setPicked] = useState<string[]>([]);
  const [current, setCurrent] = useState<string | null>(null);
  const [left, setLeft] = useState<number | null>(null);
  const [shuffling, setShuffling] = useState(false);

  const [clockMode, setClockMode] = useState<"countdown" | "stopwatch">("countdown");
  const [muted, setMuted] = useState(false);
  const mutedRef = useRef(muted);
  useEffect(() => {
    mutedRef.current = muted;
  }, [muted]);

  // Countdown state
  const [duration, setDuration] = useState(3 * 60_000);
  const [remaining, setRemaining] = useState(3 * 60_000);
  const [endsAt, setEndsAt] = useState<number | null>(null);
  const [finished, setFinished] = useState(false);

  // Stopwatch state
  const [elapsed, setElapsed] = useState(0);
  const [startedAt, setStartedAt] = useState<number | null>(null);

  const stage = useRef<HTMLDivElement>(null);

  useEffect(() => save(NAMES_KEY, text), [text]);

  useEffect(() => {
    if (endsAt === null) return;
    const id = setInterval(() => {
      const ms = endsAt - Date.now();
      setRemaining(Math.max(0, ms));
      if (ms <= 0) {
        setEndsAt(null);
        setFinished(true);
        if (!mutedRef.current) beep();
      }
    }, 200);
    return () => clearInterval(id);
  }, [endsAt]);

  useEffect(() => {
    if (startedAt === null) return;
    const id = setInterval(() => setElapsed(Date.now() - startedAt), 200);
    return () => clearInterval(id);
  }, [startedAt]);

  function pick() {
    const result = pickNext(names, picked);
    if (!result) return;
    const land = () => {
      setCurrent(result.name);
      setPicked(result.picked);
      setLeft(result.left);
      setShuffling(false);
    };
    if (reducedMotion() || names.length < 2) return land();
    setShuffling(true);
    let n = 0;
    const id = setInterval(() => {
      setCurrent(names[Math.floor(Math.random() * names.length)]);
      if (++n >= 12) {
        clearInterval(id);
        land();
      }
    }, 70);
  }

  function setMinutes(min: number) {
    const ms = Math.round(Math.max(0.1, Math.min(180, min)) * 60_000);
    setDuration(ms);
    setRemaining(ms);
    setEndsAt(null);
    setFinished(false);
  }

  function addOneMinute() {
    setFinished(false);
    setDuration((d) => d + 60_000);
    setRemaining((r) => r + 60_000);
    if (endsAt !== null) setEndsAt((t) => (t ?? Date.now()) + 60_000);
  }

  function startPause() {
    if (clockMode === "stopwatch") {
      if (startedAt !== null) {
        setElapsed(Date.now() - startedAt);
        setStartedAt(null);
      } else {
        setStartedAt(Date.now() - elapsed);
      }
      return;
    }
    if (endsAt !== null) {
      setEndsAt(null);
    } else {
      const from = remaining > 0 ? remaining : duration;
      setRemaining(from);
      setFinished(false);
      setEndsAt(Date.now() + from);
    }
  }

  function resetClock() {
    if (clockMode === "stopwatch") {
      setStartedAt(null);
      setElapsed(0);
    } else {
      setMinutes(duration / 60_000);
    }
  }

  const running = clockMode === "countdown" ? endsAt !== null : startedAt !== null;
  const shownTime = clockMode === "countdown" ? formatTime(remaining) : formatTime(elapsed);

  return (
    <div className="picker">
      <div className="picker-list">
        <label htmlFor="picker-names">Class list (one name per line)</label>
        <textarea
          id="picker-names"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setPicked([]);
            setLeft(null);
          }}
          rows={12}
          placeholder={"Ana\nBen\nCy"}
        />
        <p className="side-note">{names.length} {names.length === 1 ? "name" : "names"}, saved in this browser</p>
      </div>

      <div className="picker-stage" ref={stage}>
        <section className="picker-card">
          <div className={`picker-name${shuffling ? " shuffling" : ""}`} aria-live="polite">
            {current ?? (names.length ? "Who's next?" : "Add some names")}
          </div>
          <div className="picker-row">
            <button className="btn primary big" onClick={pick} disabled={names.length === 0 || shuffling}>
              Pick a student
            </button>
            <button
              className="btn"
              onClick={() => {
                setPicked([]);
                setCurrent(null);
                setLeft(null);
              }}
              disabled={picked.length === 0}
            >
              New round
            </button>
          </div>
          {left !== null && (
            <p className="side-note">
              {left === 0 ? "Everyone's had a turn. Next pick starts a new round." : `${left} left this round`}
            </p>
          )}
        </section>

        <section className={`picker-card${clockMode === "countdown" && finished ? " timer-done" : ""}`}>
          <div className="picker-row">
            <div className="seg" role="group" aria-label="Timer mode">
              <button
                className={clockMode === "countdown" ? "active" : ""}
                aria-pressed={clockMode === "countdown"}
                onClick={() => setClockMode("countdown")}
              >
                Countdown
              </button>
              <button
                className={clockMode === "stopwatch" ? "active" : ""}
                aria-pressed={clockMode === "stopwatch"}
                onClick={() => setClockMode("stopwatch")}
              >
                Stopwatch
              </button>
            </div>
            {clockMode === "countdown" && (
              <button
                className="btn small"
                aria-pressed={muted}
                onClick={() => setMuted((m) => !m)}
                title={muted ? "Unmute alarm sound" : "Mute alarm sound"}
              >
                {muted ? "🔇 Muted" : "🔊 Sound"}
              </button>
            )}
          </div>
          <div className="timer" role="timer" aria-live="off">{shownTime}</div>
          {clockMode === "countdown" && (
            <div className="picker-row">
              {PRESETS.map((m) => (
                <button key={m} className="btn small" onClick={() => setMinutes(m)}>
                  {m} min
                </button>
              ))}
              <button className="btn small" onClick={addOneMinute} title="Add 1 minute">+1 min</button>
              <label className="timer-custom">
                <input
                  type="number"
                  min={0.1}
                  max={180}
                  step={0.5}
                  aria-label="Minutes"
                  value={Math.round((duration / 60_000) * 10) / 10}
                  onChange={(e) => e.target.value && setMinutes(Number(e.target.value))}
                />
                min
              </label>
            </div>
          )}
          <div className="picker-row">
            <button className="btn primary big" onClick={startPause}>
              {running
                ? "Pause"
                : clockMode === "countdown"
                  ? remaining > 0 && remaining < duration
                    ? "Resume"
                    : "Start"
                  : elapsed > 0
                    ? "Resume"
                    : "Start"}
            </button>
            <button className="btn" onClick={resetClock}>Reset</button>
            <button className="btn" onClick={() => stage.current?.requestFullscreen?.()}>Fullscreen</button>
          </div>
          {clockMode === "countdown" && finished && <p className="timer-note">Time's up!</p>}
        </section>
      </div>
    </div>
  );
}
