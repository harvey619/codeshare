import { useEffect, useMemo, useRef, useState } from "react";
import { formatBytes, randomString } from "./lib";
import { CopyButton } from "./shared";

const SETS = { lower: "abcdefghijklmnopqrstuvwxyz", upper: "ABCDEFGHIJKLMNOPQRSTUVWXYZ", digits: "0123456789", symbols: "!@#$%^&*-_=+?" };
type SetName = keyof typeof SETS;
const LOOKALIKES = /[Il1O0o]/g;
const HASHES = ["SHA-256", "SHA-1", "SHA-512"] as const;

const WORDS = [
  "apple", "atlas", "badge", "baker", "berry", "bison", "blaze", "bloom", "board", "breeze", "brick", "brook",
  "cabin", "camel", "cedar", "chalk", "chess", "cliff", "cloud", "clover", "cobalt", "comet", "coral", "crane",
  "creek", "crown", "daisy", "delta", "drift", "eagle", "ember", "falcon", "fern", "finch", "fjord", "flame",
  "flint", "flora", "frost", "garden", "gecko", "glacier", "globe", "grain", "granite", "grove", "harbor", "hazel",
  "heron", "honey", "ivory", "jasper", "jolly", "kayak", "koala", "lagoon", "larch", "laser", "lemon", "lilac",
  "linen", "lotus", "lunar", "mango", "maple", "marble", "meadow", "melon", "mint", "misty", "moose", "mossy",
  "nectar", "noble", "north", "nutmeg", "oasis", "ocean", "olive", "onion", "opal", "orbit", "orchid", "otter",
  "panda", "paper", "peach", "pearl", "pebble", "pepper", "petal", "piano", "pixel", "planet", "plaza", "plume",
  "polar", "poppy", "prism", "puffin", "quartz", "quill", "radar", "raven", "reef", "ridge", "river", "robin",
  "rocket", "sable", "saffron", "sage", "sailor", "salmon", "sandal", "saturn", "scout", "shell", "silver", "slate",
  "solar", "spark", "sparrow", "spice", "spruce", "squid", "starry", "stone", "storm", "sugar", "summit", "sunny",
  "swift", "syrup", "tango", "thistle", "tiger", "timber", "topaz", "tulip", "turtle", "umbra", "velvet", "violet",
  "walnut", "wave", "willow", "winter", "wombat", "yarrow", "zephyr", "zinc",
];

function randomPassphrase(words: number) {
  const buf = new Uint32Array(words);
  crypto.getRandomValues(buf);
  return [...buf].map((n) => WORDS[n % WORDS.length]).join("-");
}

async function digestHex(algo: (typeof HASHES)[number], data: BufferSource) {
  const buf = await crypto.subtle.digest(algo, data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export default function GenerateTool() {
  const [uuids, setUuids] = useState<string[]>(() => [crypto.randomUUID()]);
  const [count, setCount] = useState(1);

  const [passMode, setPassMode] = useState<"chars" | "phrase">("chars");
  const [length, setLength] = useState(16);
  const [wordCount, setWordCount] = useState(5);
  const [sets, setSets] = useState<Record<SetName, boolean>>({ lower: true, upper: true, digits: true, symbols: false });
  const [clear, setClear] = useState(true);
  const [round, setRound] = useState(0);

  const [text, setText] = useState("");
  const [hashFile, setHashFile] = useState<{ name: string; size: number; bytes: ArrayBuffer } | null>(null);
  const [algo, setAlgo] = useState<(typeof HASHES)[number]>("SHA-256");
  const [hash, setHash] = useState("");
  const [expected, setExpected] = useState("");
  const [dragging, setDragging] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const alphabet = () => {
    const all = (Object.keys(SETS) as SetName[]).filter((k) => sets[k]).map((k) => SETS[k]).join("");
    return clear ? all.replace(LOOKALIKES, "") : all;
  };
  const password = useMemo(() => {
    if (passMode === "phrase") return randomPassphrase(wordCount);
    const chars = alphabet();
    return chars ? randomString(length, chars) : "";
  }, [passMode, wordCount, length, sets, clear, round]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    let current = true;
    const data = hashFile ? hashFile.bytes : text ? new TextEncoder().encode(text) : null;
    if (!data) return;
    digestHex(algo, data).then((hex) => current && setHash(hex));
    return () => {
      current = false;
    };
  }, [text, hashFile, algo]);

  async function pickFile(file: File | undefined) {
    if (!file) return;
    setHashFile({ name: file.name, size: file.size, bytes: await file.arrayBuffer() });
  }

  const shownHash = hashFile || text ? hash : "";
  const bits =
    passMode === "phrase"
      ? Math.round(wordCount * Math.log2(WORDS.length))
      : Math.round(length * Math.log2(Math.max(2, alphabet().length)));
  const cleanExpected = expected.trim().toLowerCase();
  const match = cleanExpected && shownHash ? cleanExpected === shownHash.toLowerCase() : null;

  return (
    <div className="stack">
      <section className="card">
        <h2>UUID</h2>
        <div className="json-bar">
          <label>How many <input className="num" type="number" min={1} max={50} value={count} onChange={(e) => setCount(Math.max(1, Math.min(50, Number(e.target.value) || 1)))} /></label>
          <button className="btn primary" onClick={() => setUuids(Array.from({ length: count }, () => crypto.randomUUID()))}>Generate</button>
          <CopyButton text={uuids.join("\n")} label={uuids.length > 1 ? "Copy all" : "Copy"} className="btn" />
        </div>
        <pre className="result" aria-label="UUIDs">{uuids.join("\n")}</pre>
      </section>

      <section className="card">
        <h2>Password</h2>
        <div className="json-bar">
          <div className="seg" role="group" aria-label="Password style">
            <button className={passMode === "chars" ? "active" : ""} aria-pressed={passMode === "chars"} onClick={() => setPassMode("chars")}>Characters</button>
            <button className={passMode === "phrase" ? "active" : ""} aria-pressed={passMode === "phrase"} onClick={() => setPassMode("phrase")}>Passphrase</button>
          </div>
          {passMode === "chars" ? (
            <>
              <label>Length <input type="range" min={6} max={64} value={length} onChange={(e) => setLength(Number(e.target.value))} /> <strong>{length}</strong></label>
              {(Object.keys(SETS) as SetName[]).map((k) => (
                <label key={k}><input type="checkbox" checked={sets[k]} onChange={(e) => setSets({ ...sets, [k]: e.target.checked })} /> {k}</label>
              ))}
              <label title="Leaves out I, l, 1, O, 0 and o"><input type="checkbox" checked={clear} onChange={(e) => setClear(e.target.checked)} /> no look-alikes</label>
            </>
          ) : (
            <label>Words <input type="range" min={3} max={8} value={wordCount} onChange={(e) => setWordCount(Number(e.target.value))} /> <strong>{wordCount}</strong></label>
          )}
        </div>
        <pre className="result big" aria-label="Password">{password || "Pick at least one kind of character"}</pre>
        <div className="json-bar">
          <button className="btn primary" onClick={() => setRound(round + 1)}>New password</button>
          <CopyButton text={password} className="btn" />
          {password && <span className="side-note">about {bits} bits of randomness, made on this device</span>}
        </div>
      </section>

      <section className="card">
        <h2>Hash & file checksum</h2>
        <div className="json-bar">
          <div className="seg" role="group" aria-label="Algorithm">
            {HASHES.map((h) => (
              <button key={h} className={algo === h ? "active" : ""} aria-pressed={algo === h} onClick={() => setAlgo(h)}>{h}</button>
            ))}
          </div>
          <button className="btn small" onClick={() => fileInput.current?.click()}>Hash a file</button>
          <input ref={fileInput} type="file" hidden onChange={(e) => { pickFile(e.target.files?.[0]); e.target.value = ""; }} />
          {hashFile && <button className="btn small" onClick={() => setHashFile(null)}>Clear file</button>}
          <CopyButton text={shownHash} className="btn small" />
        </div>
        {hashFile ? (
          <p className="side-note">Hashing file: <strong>{hashFile.name}</strong> ({formatBytes(hashFile.size)})</p>
        ) : (
          <textarea
            className={`code-area short${dragging ? " drop-over" : ""}`}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onDragOver={(e) => { e.preventDefault(); setDragging(true); }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => { e.preventDefault(); setDragging(false); pickFile(e.dataTransfer.files[0]); }}
            placeholder="Text to hash — or drop any file here to check its SHA checksum"
            aria-label="Text to hash"
            spellCheck={false}
          />
        )}
        <pre className="result" aria-label="Hash">{shownHash || "The hash appears here"}</pre>
        <label className="field">
          Verify against expected hash (optional)
          <input className="code-input" value={expected} onChange={(e) => setExpected(e.target.value)} placeholder="Paste an expected hash to compare" spellCheck={false} />
        </label>
        {match !== null && (
          <p className={`json-status ${match ? "ok" : "bad"}`} role="status">
            {match ? "✓ Exact match" : "✗ Does not match"}
          </p>
        )}
      </section>
    </div>
  );
}
