import { useState, type CSSProperties } from "react";
import { CopyButton } from "./shared";

type Mode = "flex" | "grid";

export default function CssLayoutTool() {
  const [mode, setMode] = useState<Mode>("flex");
  const [count, setCount] = useState(5);
  const [gap, setGap] = useState(12);

  // Flex options
  const [direction, setDirection] = useState<"row" | "column" | "row-reverse" | "column-reverse">("row");
  const [justify, setJustify] = useState("flex-start");
  const [align, setAlign] = useState("stretch");
  const [wrap, setWrap] = useState<"nowrap" | "wrap">("wrap");

  // Grid options
  const [cols, setCols] = useState("repeat(3, 1fr)");
  const [justifyItems, setJustifyItems] = useState("stretch");
  const [alignItems, setAlignItems] = useState("stretch");

  const stageStyle: CSSProperties =
    mode === "flex"
      ? { display: "flex", flexDirection: direction, justifyContent: justify, alignItems: align, flexWrap: wrap, gap }
      : { display: "grid", gridTemplateColumns: cols, justifyItems, alignItems, gap };

  const css =
    mode === "flex"
      ? `.container {\n  display: flex;\n  flex-direction: ${direction};\n  justify-content: ${justify};\n  align-items: ${align};\n  flex-wrap: ${wrap};\n  gap: ${gap}px;\n}`
      : `.container {\n  display: grid;\n  grid-template-columns: ${cols};\n  justify-items: ${justifyItems};\n  align-items: ${alignItems};\n  gap: ${gap}px;\n}`;

  return (
    <div className="stack">
      <div className="json-bar">
        <div className="seg" role="group" aria-label="Layout mode">
          <button className={mode === "flex" ? "active" : ""} aria-pressed={mode === "flex"} onClick={() => setMode("flex")}>Flexbox</button>
          <button className={mode === "grid" ? "active" : ""} aria-pressed={mode === "grid"} onClick={() => setMode("grid")}>CSS Grid</button>
        </div>
        <label>Items <input type="range" min={1} max={12} value={count} onChange={(e) => setCount(Number(e.target.value))} /> <strong>{count}</strong></label>
        <label>Gap <input type="range" min={0} max={32} step={2} value={gap} onChange={(e) => setGap(Number(e.target.value))} /> <strong>{gap}px</strong></label>
      </div>

      {mode === "flex" ? (
        <div className="json-bar">
          <label>
            flex-direction{" "}
            <select value={direction} onChange={(e) => setDirection(e.target.value as typeof direction)}>
              {["row", "column", "row-reverse", "column-reverse"].map((v) => <option key={v}>{v}</option>)}
            </select>
          </label>
          <label>
            justify-content{" "}
            <select value={justify} onChange={(e) => setJustify(e.target.value)}>
              {["flex-start", "center", "flex-end", "space-between", "space-around", "space-evenly"].map((v) => <option key={v}>{v}</option>)}
            </select>
          </label>
          <label>
            align-items{" "}
            <select value={align} onChange={(e) => setAlign(e.target.value)}>
              {["stretch", "flex-start", "center", "flex-end", "baseline"].map((v) => <option key={v}>{v}</option>)}
            </select>
          </label>
          <label>
            flex-wrap{" "}
            <select value={wrap} onChange={(e) => setWrap(e.target.value as typeof wrap)}>
              <option value="wrap">wrap</option>
              <option value="nowrap">nowrap</option>
            </select>
          </label>
        </div>
      ) : (
        <div className="json-bar">
          <label>
            grid-template-columns{" "}
            <select value={cols} onChange={(e) => setCols(e.target.value)}>
              <option value="repeat(2, 1fr)">repeat(2, 1fr)</option>
              <option value="repeat(3, 1fr)">repeat(3, 1fr)</option>
              <option value="repeat(4, 1fr)">repeat(4, 1fr)</option>
              <option value="200px 1fr">200px 1fr</option>
              <option value="1fr 2fr 1fr">1fr 2fr 1fr</option>
              <option value="repeat(auto-fit, minmax(110px, 1fr))">auto-fit minmax(110px, 1fr)</option>
            </select>
          </label>
          <label>
            justify-items{" "}
            <select value={justifyItems} onChange={(e) => setJustifyItems(e.target.value)}>
              {["stretch", "start", "center", "end"].map((v) => <option key={v}>{v}</option>)}
            </select>
          </label>
          <label>
            align-items{" "}
            <select value={alignItems} onChange={(e) => setAlignItems(e.target.value)}>
              {["stretch", "start", "center", "end"].map((v) => <option key={v}>{v}</option>)}
            </select>
          </label>
        </div>
      )}

      <div className="layout-stage" style={stageStyle} aria-label="Layout preview">
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="layout-box" style={{ minHeight: i % 3 === 1 ? 74 : 52 }}>
            {i + 1}
          </div>
        ))}
      </div>

      <section className="card">
        <div className="field-head">
          <h2>Generated CSS</h2>
          <CopyButton text={css} label="Copy CSS" />
        </div>
        <pre className="result" aria-label="Generated CSS">{css}</pre>
      </section>
    </div>
  );
}
