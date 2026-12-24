import { useEffect, useState } from "react";
import { normalizeRoomName, randomRoomName } from "../shared/limits";
import { loadRecentRooms } from "./room";

type Props = {
  currentPath: string;
  onClose: () => void;
};

export default function RoomSwitcher({ currentPath, onClose }: Props) {
  const [draft, setDraft] = useState("");
  const [recent] = useState(loadRecentRooms);
  const clean = normalizeRoomName(draft);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  function submit(e: React.FormEvent) {
    e.preventDefault();
    const target = clean ?? randomRoomName();
    location.href = `/${target}`;
  }

  return (
    <div className="backdrop" onClick={onClose}>
      <form className="dialog switcher-dialog" role="dialog" aria-label="Switch room" onSubmit={submit} onClick={(e) => e.stopPropagation()}>
        <label htmlFor="switch-room-input">Go to room</label>
        <input
          id="switch-room-input"
          autoFocus
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          placeholder="Type room name (e.g. claude, python-1)"
          maxLength={80}
        />
        <p className="hint">
          {clean ? `${location.host}/${clean}` : "Type a name and press Enter, or leave blank for a random room"}
        </p>

        {recent.length > 0 && (
          <div className="switcher-section">
            <span className="switcher-title">Recent rooms</span>
            <div className="switcher-pills">
              {recent.map((r) => (
                <a key={r} href={`/${r}`} className={`switcher-pill${currentPath === `/${r}` ? " active" : ""}`}>
                  /{r}
                </a>
              ))}
            </div>
          </div>
        )}

        <div className="switcher-section">
          <span className="switcher-title">Quick destinations</span>
          <div className="switcher-pills">
            <a href="/now" className={`switcher-pill${currentPath === "/now" ? " active" : ""}`}>/now</a>
            <a href="/tools" className="switcher-pill">/tools</a>
            <a href="/tools/python" className="switcher-pill">🐍 Python</a>
            <a href="/tools/web" className="switcher-pill">⚡ Web Studio</a>
            <a href="/tools/cpp" className="switcher-pill">⚙️ C++</a>
          </div>
        </div>

        <div className="dialog-actions">
          <button type="button" className="btn" onClick={onClose}>Cancel</button>
          <button type="submit" className="btn primary">{clean ? `Open /${clean}` : "Random room"}</button>
        </div>
      </form>
    </div>
  );
}
