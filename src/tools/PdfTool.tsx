import { useState } from "react";
import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";
import { buildZip } from "../../shared/zip";
import { formatBytes, parsePageRanges } from "./lib";
import { DropZone } from "./shared";
import { baseName, canvasBlob, downloadBlob } from "./util";

type Mode = "merge" | "extract" | "rotate" | "split" | "images";
const MODES: [Mode, string][] = [
  ["merge", "Merge PDFs"],
  ["extract", "Extract pages"],
  ["rotate", "Rotate pages"],
  ["split", "Split to .zip"],
  ["images", "Images to PDF"],
];
const A4 = { w: 595.28, h: 841.89 };

const pdfBlob = (bytes: Uint8Array) => new Blob([bytes as BlobPart], { type: "application/pdf" });

async function embeddable(file: File) {
  if (file.type === "image/jpeg" || file.type === "image/png") return { bytes: await file.arrayBuffer(), jpeg: file.type === "image/jpeg" };
  const bitmap = await createImageBitmap(file);
  const canvas = document.createElement("canvas");
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext("2d")!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return { bytes: await (await canvasBlob(canvas, "image/png")).arrayBuffer(), jpeg: false };
}

async function stampPageNumbers(doc: PDFDocument) {
  const font = await doc.embedFont(StandardFonts.Helvetica);
  const all = doc.getPages();
  all.forEach((page, i) => {
    const label = `${i + 1} / ${all.length}`;
    const size = 10;
    const width = font.widthOfTextAtSize(label, size);
    page.drawText(label, { x: (page.getWidth() - width) / 2, y: 14, size, font, color: rgb(0.35, 0.35, 0.35) });
  });
}

export default function PdfTool() {
  const [mode, setMode] = useState<Mode>("merge");
  const [files, setFiles] = useState<File[]>([]);
  const [pages, setPages] = useState<number | null>(null);
  const [ranges, setRanges] = useState("");
  const [invertExtract, setInvertExtract] = useState(false);
  const [angle, setAngle] = useState(90);
  const [addNumbers, setAddNumbers] = useState(false);
  const [fitA4, setFitA4] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const wantsPdf = mode !== "images";
  const singlePdf = mode === "extract" || mode === "rotate" || mode === "split";

  function switchMode(m: Mode) {
    setMode(m);
    setFiles([]);
    setPages(null);
    setError(null);
  }

  async function add(list: File[]) {
    setError(null);
    const ok = list.filter((f) => (wantsPdf ? f.type === "application/pdf" || f.name.toLowerCase().endsWith(".pdf") : f.type.startsWith("image/")));
    if (!ok.length) return setError(wantsPdf ? "Those aren't PDF files." : "Those aren't images.");
    if (singlePdf) {
      try {
        const doc = await PDFDocument.load(await ok[0].arrayBuffer());
        setFiles([ok[0]]);
        setPages(doc.getPageCount());
        setRanges(`1-${doc.getPageCount()}`);
      } catch {
        setError("Couldn't open that PDF (it may be password-protected).");
      }
    } else {
      setFiles([...files, ...ok]);
    }
  }

  function shift(i: number, by: number) {
    const next = [...files];
    const [f] = next.splice(i, 1);
    next.splice(i + by, 0, f);
    setFiles(next);
  }

  async function go() {
    setBusy(true);
    setError(null);
    try {
      if (mode === "split") {
        const src = await PDFDocument.load(await files[0].arrayBuffer());
        const total = src.getPageCount();
        const stem = baseName(files[0].name);
        const pad = String(total).length;
        const entries: { name: string; content: Uint8Array }[] = [];
        for (let i = 0; i < total; i++) {
          const single = await PDFDocument.create();
          const [page] = await single.copyPages(src, [i]);
          single.addPage(page);
          entries.push({ name: `${stem}-page-${String(i + 1).padStart(pad, "0")}.pdf`, content: await single.save() });
        }
        downloadBlob(new Blob([buildZip(entries)], { type: "application/zip" }), `${stem}-pages.zip`);
        setBusy(false);
        return;
      }

      if (mode === "rotate") {
        const doc = await PDFDocument.load(await files[0].arrayBuffer());
        const wanted = parsePageRanges(ranges, doc.getPageCount());
        const all = doc.getPages();
        for (const idx of new Set(wanted)) {
          const cur = all[idx].getRotation().angle;
          all[idx].setRotation(degrees((cur + angle) % 360));
        }
        if (addNumbers) await stampPageNumbers(doc);
        downloadBlob(pdfBlob(await doc.save()), `${baseName(files[0].name)}-rotated.pdf`);
        setBusy(false);
        return;
      }

      const out = await PDFDocument.create();
      if (mode === "merge") {
        for (const f of files) {
          const src = await PDFDocument.load(await f.arrayBuffer());
          (await out.copyPages(src, src.getPageIndices())).forEach((p) => out.addPage(p));
        }
        if (addNumbers) await stampPageNumbers(out);
        downloadBlob(pdfBlob(await out.save()), "merged.pdf");
      } else if (mode === "extract") {
        const src = await PDFDocument.load(await files[0].arrayBuffer());
        const picked = parsePageRanges(ranges, src.getPageCount());
        const wanted = invertExtract
          ? src.getPageIndices().filter((idx) => !picked.includes(idx))
          : picked;
        if (wanted.length === 0) throw new Error("You can't delete every page.");
        (await out.copyPages(src, wanted)).forEach((p) => out.addPage(p));
        if (addNumbers) await stampPageNumbers(out);
        downloadBlob(pdfBlob(await out.save()), `${baseName(files[0].name)}-pages.pdf`);
      } else {
        for (const f of files) {
          const { bytes, jpeg } = await embeddable(f);
          const image = jpeg ? await out.embedJpg(bytes) : await out.embedPng(bytes);
          if (fitA4) {
            const landscape = image.width > image.height;
            const [pw, ph] = landscape ? [A4.h, A4.w] : [A4.w, A4.h];
            const margin = 24;
            const scale = Math.min((pw - margin * 2) / image.width, (ph - margin * 2) / image.height);
            const [w, h] = [image.width * scale, image.height * scale];
            out.addPage([pw, ph]).drawImage(image, { x: (pw - w) / 2, y: (ph - h) / 2, width: w, height: h });
          } else {
            out.addPage([image.width, image.height]).drawImage(image, { x: 0, y: 0, width: image.width, height: image.height });
          }
        }
        if (addNumbers) await stampPageNumbers(out);
        downloadBlob(pdfBlob(await out.save()), "images.pdf");
      }
    } catch (err) {
      setError(err instanceof Error && (mode === "extract" || mode === "rotate") ? err.message : "Couldn't build the PDF. One of the files may be damaged or password-protected.");
    }
    setBusy(false);
  }

  const ready = mode === "merge" ? files.length >= 2 : files.length >= 1;
  const actionLabel =
    busy
      ? "Working…"
      : mode === "merge"
        ? "Merge and download"
        : mode === "extract"
          ? "Extract and download"
          : mode === "rotate"
            ? "Rotate and download"
            : mode === "split"
              ? "Split and download .zip"
              : "Make PDF";

  return (
    <div className="stack">
      <div className="seg" role="group" aria-label="What to do">
        {MODES.map(([m, label]) => (
          <button key={m} className={mode === m ? "active" : ""} aria-pressed={mode === m} onClick={() => switchMode(m)}>{label}</button>
        ))}
      </div>
      <p className="side-note">Everything happens in your browser. Your files are not uploaded anywhere.</p>
      <DropZone
        key={mode}
        accept={wantsPdf ? "application/pdf,.pdf" : "image/*"}
        multiple={!singlePdf}
        title={mode === "merge" ? "Drop or choose PDFs to join" : singlePdf ? "Drop or choose one PDF" : "Drop, paste or choose images"}
        hint={
          mode === "merge"
            ? "They are joined in the order shown below"
            : mode === "extract"
              ? "Then choose which pages to keep (or delete)"
              : mode === "rotate"
                ? "Rotate all pages or specific ranges"
                : mode === "split"
                  ? "Every page becomes its own PDF inside one .zip"
                  : "Each image becomes one page"
        }
        disabled={busy}
        onFiles={add}
      />
      {error && <p className="json-status bad" role="status">✗ {error}</p>}

      {files.length > 0 && (
        <ol className="pdf-list">
          {files.map((f, i) => (
            <li key={`${f.name}-${i}`}>
              <span className="img-name">{f.name}</span>
              <span className="side-note">{formatBytes(f.size)}{singlePdf && pages ? ` · ${pages} pages` : ""}</span>
              {!singlePdf && (
                <>
                  <button className="btn small" disabled={i === 0} onClick={() => shift(i, -1)} aria-label={`Move ${f.name} up`}>↑</button>
                  <button className="btn small" disabled={i === files.length - 1} onClick={() => shift(i, 1)} aria-label={`Move ${f.name} down`}>↓</button>
                </>
              )}
              <button className="btn small" onClick={() => (setFiles(files.filter((_, j) => j !== i)), setPages(null))} aria-label={`Remove ${f.name}`}>✕</button>
            </li>
          ))}
        </ol>
      )}

      {(mode === "extract" || mode === "rotate") && pages && (
        <div className="stack">
          <label className="field">
            {mode === "extract" ? (invertExtract ? "Pages to delete" : "Pages to keep") : "Pages to rotate"}
            <input className="code-input" value={ranges} onChange={(e) => setRanges(e.target.value)} placeholder="1-3, 5, 8-" aria-label="Pages to keep" />
          </label>
          {mode === "extract" && (
            <label><input type="checkbox" checked={invertExtract} onChange={(e) => setInvertExtract(e.target.checked)} /> Delete these pages instead of keeping them</label>
          )}
          {mode === "rotate" && (
            <div className="json-bar">
              <span>Turn</span>
              <div className="seg" role="group" aria-label="Rotation angle">
                {[90, 180, 270].map((deg) => (
                  <button key={deg} className={angle === deg ? "active" : ""} aria-pressed={angle === deg} onClick={() => setAngle(deg)}>{deg}°</button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      {mode === "images" && files.length > 0 && (
        <label><input type="checkbox" checked={fitA4} onChange={(e) => setFitA4(e.target.checked)} /> Fit each image on an A4 page (off: page is the image's size)</label>
      )}
      {mode !== "split" && files.length > 0 && (
        <label><input type="checkbox" checked={addNumbers} onChange={(e) => setAddNumbers(e.target.checked)} /> Stamp page numbers at the bottom</label>
      )}
      <div>
        <button className="btn primary big" disabled={!ready || busy} onClick={go}>
          {actionLabel}
        </button>
        {mode === "merge" && files.length === 1 && <span className="side-note"> Add at least one more PDF.</span>}
      </div>
    </div>
  );
}
