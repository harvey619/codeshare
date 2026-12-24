import { useEffect, useRef, useState } from "react";
import { formatSize, type FileMeta, type ImageMeta } from "./images";

type Props = {
  /** API base: /api/rooms/<room>, or /api/view/<token> for view-only links. */
  base: string;
  readOnly: boolean;
  images: ImageMeta[];
  files: FileMeta[];
  error: string | null;
  /** What's uploading right now (with progress), or null. */
  busy: string | null;
  onPick: (list: File[]) => void;
  onDelete: (kind: "images" | "files", id: string) => Promise<void>;
};

function addedTime(at: number) {
  if (!at) return "";
  return new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export default function Sidebar({ base, readOnly, images, files, error, busy, onPick, onDelete }: Props) {
  const [open, setOpen] = useState<ImageMeta | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const src = (img: ImageMeta) => `${base}/images/${img.id}`;
  const empty = images.length === 0 && files.length === 0;

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(null);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  async function remove(kind: "images" | "files", id: string, name: string) {
    if (!confirm(`Remove ${name} for everyone?`)) return;
    setRemoving(id);
    try {
      await onDelete(kind, id);
      if (open?.id === id) setOpen(null);
    } finally {
      setRemoving(null);
    }
  }

  return (
    <aside
      className={`sidebar${empty && !busy && !error ? " empty" : ""}`}
      onDragOver={(e) => !readOnly && e.preventDefault()}
    >
      {!readOnly && (
        <button className="btn small side-drop" onClick={() => input.current?.click()} disabled={!!busy}>
          + Add files (or drop)
        </button>
      )}
      <input
        ref={input}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          onPick([...(e.target.files ?? [])]);
          e.target.value = "";
        }}
      />
      {busy && <p className="side-note" role="status">{busy}</p>}
      {error && <p className="side-note error" role="alert">{error}</p>}
      {empty && !busy && <p className="side-note">{readOnly ? "No images or files yet" : "Paste, drop or add images and files"}</p>}

      {images.length > 0 && (
        <section>
          <div className="side-head">
            Images <span className="count">{images.length}</span>
          </div>
          <ul className="thumbs">
            {images.map((img) => (
              <li key={img.id} className="thumb-item">
                <button
                  className="thumb"
                  onClick={() => setOpen(img)}
                  title={img.addedAt ? `${img.name} (${addedTime(img.addedAt)})` : img.name}
                >
                  <img src={src(img)} alt={img.name} loading="lazy" />
                </button>
                {!readOnly && (
                  <button
                    className="thumb-del"
                    disabled={removing === img.id}
                    onClick={() => remove("images", img.id, img.name)}
                    title={`Remove ${img.name}`}
                    aria-label={`Remove ${img.name}`}
                  >
                    ✕
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {files.length > 0 && (
        <section>
          <div className="side-head">
            Files <span className="count">{files.length}</span>
          </div>
          <ul className="files">
            {files.map((f) => (
              <li key={f.id} className="file-row">
                <a
                  className="file"
                  href={`${base}/files/${f.id}`}
                  download={f.name}
                  title={f.addedAt ? `${f.name} · ${formatSize(f.size)} · ${addedTime(f.addedAt)}` : f.name}
                >
                  <span className="file-name">{f.name}</span>
                  <span className="file-size">{formatSize(f.size)}</span>
                </a>
                {!readOnly && (
                  <button
                    className="file-del"
                    disabled={removing === f.id}
                    onClick={() => remove("files", f.id, f.name)}
                    title={`Remove ${f.name}`}
                    aria-label={`Remove ${f.name}`}
                  >
                    ✕
                  </button>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      {open && (
        <div className="lightbox" role="dialog" aria-label={open.name} onClick={() => setOpen(null)}>
          <img src={src(open)} alt={open.name} />
        </div>
      )}
    </aside>
  );
}
