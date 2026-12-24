import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";

type Props = {
  /** Room slug when inside an editable room (enables Can edit / View only switch). */
  room?: string | null;
  /** Live people count in the room (optional). */
  peopleCount?: number;
  onClose: () => void;
};

export default function BigUrlDialog({ room, peopleCount, onClose }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [viewOnly, setViewOnly] = useState(false);
  const [viewUrl, setViewUrl] = useState<string | null>(null);
  const [loadingView, setLoadingView] = useState(false);
  const [viewError, setViewError] = useState<string | null>(null);
  const [qrSvg, setQrSvg] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Dynamically reflects whatever /path the user is currently on.
  const basePath = room ? `/${room}` : location.pathname;
  const activeUrl = viewOnly && viewUrl ? viewUrl : `${location.origin}${basePath}`;
  const parsed = new URL(activeUrl);
  const displayHost = parsed.host;
  const displayPath = parsed.pathname === "/" ? "" : parsed.pathname;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  useEffect(() => {
    let alive = true;
    QRCode.toString(activeUrl, {
      type: "svg",
      margin: 2,
      errorCorrectionLevel: "M",
      color: { dark: "#0b0e14", light: "#ffffff" },
    })
      .then((svg) => {
        if (alive) setQrSvg(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
      })
      .catch(() => {
        if (alive) setQrSvg(null);
      });
    return () => {
      alive = false;
    };
  }, [activeUrl]);

  async function selectViewOnly(next: boolean) {
    setViewError(null);
    if (!next) {
      setViewOnly(false);
      return;
    }
    if (viewUrl) {
      setViewOnly(true);
      return;
    }
    if (!room) return;
    setLoadingView(true);
    try {
      const res = await fetch(`/api/rooms/${room}/view-link`);
      if (!res.ok) throw new Error();
      const { token } = (await res.json()) as { token: string };
      setViewUrl(`${location.origin}/view/${token}`);
      setViewOnly(true);
    } catch {
      setViewError("Couldn't create view-only link.");
    } finally {
      setLoadingView(false);
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(activeUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore
    }
  }

  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else wrapRef.current?.requestFullscreen?.();
  }

  // Scale font size dynamically so even long paths stay huge and single-screen readable.
  const fullLen = displayHost.length + displayPath.length;
  const sizeClass = fullLen > 36 ? "compact" : fullLen > 24 ? "medium" : "giant";

  return (
    <div ref={wrapRef} className="big-url-overlay" role="dialog" aria-label="Big link display" onClick={onClose}>
      <div className="big-url-stage" onClick={(e) => e.stopPropagation()}>
        <div className="big-url-top">
          <div className="big-url-meta">
            <span className="big-url-eyebrow">
              {viewOnly ? "VIEW-ONLY LINK" : room ? "JOIN THIS ROOM" : "OPEN THIS PAGE"}
            </span>
            {typeof peopleCount === "number" && (
              <span className="big-url-people">
                <span className="big-url-dot" aria-hidden="true" />
                {peopleCount} {peopleCount === 1 ? "person" : "people"} in room
              </span>
            )}
          </div>
          <div className="big-url-controls">
            {room && (
              <div className="seg" role="group" aria-label="Link access">
                <button className={!viewOnly ? "active" : ""} aria-pressed={!viewOnly} onClick={() => selectViewOnly(false)}>
                  Can edit
                </button>
                <button className={viewOnly ? "active" : ""} aria-pressed={viewOnly} disabled={loadingView} onClick={() => selectViewOnly(true)}>
                  {loadingView ? "Loading…" : "View only"}
                </button>
              </div>
            )}
            <button className="btn" onClick={copy}>{copied ? "Copied ✓" : "Copy link"}</button>
            <button className="btn" onClick={toggleFullscreen} title="Toggle fullscreen">⛶ Fullscreen</button>
            <button className="btn primary" onClick={onClose}>Close</button>
          </div>
        </div>

        <div className="big-url-body">
          <div className="big-url-text-col">
            <p className="big-url-label">Type this in your browser:</p>
            <div className={`big-url-value ${sizeClass}`} aria-label="Page URL">
              <span className="big-url-host">{displayHost}</span>
              {displayPath && (
                <>
                  <wbr />
                  <span className="big-url-path">{displayPath}</span>
                </>
              )}
            </div>
            {viewError && <p className="side-note error">{viewError}</p>}
            <p className="big-url-hint">Press <kbd>Esc</kbd> to return to your screen</p>
          </div>

          {qrSvg && (
            <div className="big-url-qr-col">
              <div className="big-url-qr">
                <img src={qrSvg} alt={`QR code for ${activeUrl}`} />
              </div>
              <span className="big-url-qr-cap">Or scan to open</span>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
