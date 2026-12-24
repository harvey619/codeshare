import { useState } from "react";
import { isValidPin, normalizeUsername } from "../../shared/limits";
import { base64ToBytes, saveWorkspaceCloud, type CloudKind, type CloudSession, type PyAsset, type PyTextFile } from "./pyProject";

type Props = {
  kind?: CloudKind;
  session: CloudSession | null;
  files: PyTextFile[];
  assets: PyAsset[];
  onSignIn: (session: CloudSession, loaded?: { files: PyTextFile[]; assets: PyAsset[] }) => void;
  onSignOut: () => void;
  onClose: () => void;
};

export default function PySyncDialog({ kind = "python", session, files, assets, onSignIn, onSignOut, onClose }: Props) {
  const apiPrefix = kind === "web" ? "/api/web-playground" : kind === "cpp" ? "/api/cpp-playground" : "/api/playground";
  const label = kind === "web" ? "Web" : kind === "cpp" ? "C++" : "Python";
  const [userDraft, setUserDraft] = useState(session?.username ?? "");
  const [pinDraft, setPinDraft] = useState(session?.pin ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setInfo(null);
    const username = normalizeUsername(userDraft);
    if (!username) return setError("Use 2–24 letters, numbers, - or _ (starting with a letter or number).");
    const pin = pinDraft.trim();
    if (!isValidPin(pin)) return setError("Enter a 4 to 8 digit PIN (numbers only).");

    setBusy(true);
    try {
      const res = await fetch(`${apiPrefix}/${encodeURIComponent(username)}/load`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        error?: string;
        exists?: boolean;
        files?: PyTextFile[];
        assets?: { name: string; mime: string; b64: string }[];
        updatedAt?: number;
      };
      if (!res.ok) throw new Error(data.error ?? "Couldn't open that account");

      if (data.exists && data.files && data.files.length > 0) {
        const loadedAssets = (data.assets ?? []).map((a) => ({ name: a.name, mime: a.mime, bytes: base64ToBytes(a.b64) }));
        onSignIn({ username, pin, savedAt: data.updatedAt ?? Date.now() }, { files: data.files, assets: loadedAssets });
        onClose();
        return;
      }

      // New username: save the current project right away under this username + PIN.
      const nextSession: CloudSession = { username, pin, savedAt: null };
      const savedAt = await saveWorkspaceCloud(nextSession, files, assets, kind);
      onSignIn({ ...nextSession, savedAt });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="backdrop" onClick={busy ? undefined : onClose}>
      <form className="dialog" role="dialog" aria-label={`Save or load your ${label} project`} onClick={(e) => e.stopPropagation()} onSubmit={submit}>
        <label htmlFor="py-user">Your {label} save slot</label>
        <p className="hint">
          Pick a username and a 4-digit PIN. Come back on any computer with the same username and PIN to load your files.
        </p>
        <label className="field">
          Username
          <input
            id="py-user"
            value={userDraft}
            onChange={(e) => setUserDraft(e.target.value)}
            placeholder="e.g. alex24"
            autoFocus
            autoComplete="username"
          />
        </label>
        <label className="field">
          PIN (4–8 digits)
          <input
            id="py-pin"
            type="password"
            inputMode="numeric"
            value={pinDraft}
            onChange={(e) => setPinDraft(e.target.value)}
            placeholder="e.g. 1234"
            autoComplete="current-password"
          />
        </label>
        {error && <p className="side-note error" role="alert">{error}</p>}
        {info && <p className="side-note" role="status">{info}</p>}
        <div className="dialog-actions">
          {session && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                onSignOut();
                onClose();
              }}
            >
              Sign out
            </button>
          )}
          <button type="button" className="btn" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? "Opening…" : session ? "Switch / Reload" : "Open & sync"}
          </button>
        </div>
      </form>
    </div>
  );
}
