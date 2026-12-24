import { useState } from "react";
import { formatInBase, parseInBase, twosComplement } from "./extraLib";
import { CopyButton } from "./shared";

const BASES: { radix: 2 | 8 | 10 | 16; label: string; prefix: string }[] = [
  { radix: 10, label: "Decimal", prefix: "" },
  { radix: 2, label: "Binary", prefix: "0b" },
  { radix: 16, label: "Hex", prefix: "0x" },
  { radix: 8, label: "Octal", prefix: "0o" },
];

export default function BinaryTool() {
  const [value, setValue] = useState<bigint>(42n);
  const [draft, setDraft] = useState<{ radix: 2 | 8 | 10 | 16; text: string } | null>(null);
  const [bits, setBits] = useState<8 | 16>(8);
  const [opB, setOpB] = useState("15");
  const [sample, setSample] = useState("Hi!");

  const mask = (1 << bits) - 1;
  const low = Number(value & BigInt(mask));
  const signed = twosComplement(low, bits);
  const bVal = parseInBase(opB, 10) ?? 0n;

  function onBaseChange(radix: 2 | 8 | 10 | 16, text: string) {
    setDraft({ radix, text });
    const parsed = parseInBase(text, radix);
    if (parsed !== null) setValue(parsed);
  }

  function toggleBit(bitIndex: number) {
    setDraft(null);
    setValue(BigInt(low ^ (1 << bitIndex)));
  }

  const chars = [...sample].slice(0, 32).map((ch) => {
    const cp = ch.codePointAt(0)!;
    const bytes = [...new TextEncoder().encode(ch)];
    return {
      ch,
      cp: `U+${cp.toString(16).toUpperCase().padStart(4, "0")}`,
      dec: bytes.join(" "),
      hex: bytes.map((b) => b.toString(16).toUpperCase().padStart(2, "0")).join(" "),
      bin: bytes.map((b) => b.toString(2).padStart(8, "0")).join(" "),
    };
  });

  return (
    <div className="stack">
      <section className="card">
        <h2>Number base converter</h2>
        <div className="base-grid">
          {BASES.map(({ radix, label, prefix }) => {
            const shown = draft?.radix === radix ? draft.text : formatInBase(value, radix);
            const invalid = draft?.radix === radix && draft.text.trim() !== "" && parseInBase(draft.text, radix) === null;
            return (
              <div key={radix} className="field">
                <div className="field-head">
                  <label htmlFor={`base-${radix}`}>{label}</label>
                  <CopyButton text={prefix + formatInBase(value, radix)} />
                </div>
                <input
                  id={`base-${radix}`}
                  className={`code-input${invalid ? " bad-input" : ""}`}
                  value={shown}
                  spellCheck={false}
                  onChange={(e) => onBaseChange(radix, e.target.value)}
                  onBlur={() => setDraft(null)}
                />
              </div>
            );
          })}
        </div>
      </section>

      <section className="card">
        <div className="field-head">
          <h2>Interactive bits ({bits}-bit)</h2>
          <div className="seg" role="group" aria-label="Bit width">
            {([8, 16] as const).map((w) => (
              <button key={w} className={bits === w ? "active" : ""} aria-pressed={bits === w} onClick={() => setBits(w)}>
                {w}-bit
              </button>
            ))}
          </div>
        </div>
        <p className="side-note">Click any bit to flip it between 0 and 1.</p>
        <div className="bit-strip" role="group" aria-label="Bits">
          {Array.from({ length: bits }, (_, idx) => {
            const pos = bits - 1 - idx;
            const on = ((low >> pos) & 1) === 1;
            return (
              <button key={pos} className={`bit${on ? " on" : ""}`} aria-pressed={on} onClick={() => toggleBit(pos)}>
                <strong>{on ? "1" : "0"}</strong>
                <small>{pos}</small>
              </button>
            );
          })}
        </div>
        <div className="json-bar">
          <span>Unsigned: <code>{low}</code></span>
          <span>Signed (two's complement): <code>{signed}</code></span>
          <button className="btn small" onClick={() => (setDraft(null), setValue(0n))}>Clear</button>
          <button className="btn small" onClick={() => (setDraft(null), setValue(BigInt(~low & mask)))}>Invert (~)</button>
          <button className="btn small" onClick={() => (setDraft(null), setValue(BigInt((low << 1) & mask)))}>&lt;&lt; 1</button>
          <button className="btn small" onClick={() => (setDraft(null), setValue(BigInt(low >>> 1)))}>&gt;&gt; 1</button>
        </div>
      </section>

      <section className="card">
        <h2>Bitwise operations</h2>
        <div className="json-bar">
          <span>A = <code>{value.toString()}</code></span>
          <label>
            B (decimal){" "}
            <input className="num" value={opB} onChange={(e) => setOpB(e.target.value)} aria-label="Second operand B" />
          </label>
        </div>
        <table className="grid-table">
          <thead>
            <tr><th>Op</th><th>Decimal</th><th>Binary</th><th>Hex</th></tr>
          </thead>
          <tbody>
            {([
              ["A & B (AND)", value & bVal],
              ["A | B (OR)", value | bVal],
              ["A ^ B (XOR)", value ^ bVal],
            ] as const).map(([label, res]) => (
              <tr key={label}>
                <th>{label}</th>
                <td><code>{res.toString()}</code></td>
                <td><code>{formatInBase(res, 2)}</code></td>
                <td><code>0x{formatInBase(res, 16)}</code></td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="card">
        <h2>Text to ASCII & UTF-8 bytes</h2>
        <input className="code-input" value={sample} onChange={(e) => setSample(e.target.value)} aria-label="Text to inspect" placeholder="Type letters or emoji…" />
        {chars.length > 0 && (
          <div className="table-wrap">
            <table className="grid-table">
              <thead>
                <tr><th>Char</th><th>Unicode</th><th>Decimal</th><th>Hex</th><th>Binary</th></tr>
              </thead>
              <tbody>
                {chars.map((c, i) => (
                  <tr key={i}>
                    <td><strong>{c.ch === " " ? "␣" : c.ch}</strong></td>
                    <td><code>{c.cp}</code></td>
                    <td><code>{c.dec}</code></td>
                    <td><code>{c.hex}</code></td>
                    <td><code>{c.bin}</code></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
