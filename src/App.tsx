import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from "react";
import { classReturnPath, rememberRoom, resolveRoom } from "./room";
import { getTheme, saveTheme, type Theme } from "./theme";
import { usePwa } from "./pwa";
import NewRoomDialog from "./NewRoomDialog";
import RoomSwitcher from "./RoomSwitcher";

const Editor = lazy(() => import("./Editor"));
const ToolsPage = lazy(() => import("./tools/ToolsPage"));
const AdminPage = lazy(() => import("./admin/AdminPage"));
const AboutPage = lazy(() => import("./about/AboutPage"));
const BigUrlDialog = lazy(() => import("./BigUrlDialog"));

const isToolsPath = (path: string) => /^\/tools(\/|$)/.test(path);

export default function App() {
  const [theme, setTheme] = useState<Theme>(getTheme);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    saveTheme(theme);
    const meta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
    if (meta) meta.content = theme === "dark" ? "#0b0e14" : "#f4f6fb";
  }, [theme]);

  const toggle = (
    <button
      className="btn icon"
      onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
      title={theme === "dark" ? "Switch to light" : "Switch to dark"}
      aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
    >
      {theme === "dark" ? "☀" : "☾"}
    </button>
  );

  if (isToolsPath(location.pathname)) {
    const back = classReturnPath();
    return (
      <div className="app">
        <Header
          label={location.pathname}
          actions={<><a className="btn" href={back ?? "/"}>{back ? "Back to class" : "Code room"}</a>{toggle}</>}
        />
        <div className="page-scroll">
          <Suspense fallback={<p className="tools-loading">Loading…</p>}>
            <ToolsPage />
          </Suspense>
        </div>
      </div>
    );
  }
  if (/^\/admin\/?$/.test(location.pathname)) {
    return (
      <div className="app">
        <Header label="/admin" actions={<><a className="btn" href="/tools">Tools</a>{toggle}</>} />
        <div className="page-scroll">
          <Suspense fallback={<p className="tools-loading">Loading…</p>}>
            <AdminPage />
          </Suspense>
        </div>
      </div>
    );
  }
  // Any case: phones capitalise the first letter, and /About would otherwise open the class room.
  if (/^\/about\/?$/i.test(location.pathname)) {
    const back = classReturnPath();
    return (
      <div className="app">
        {/* Not the shared Header: its logo and room switcher lead visitors into the class room. */}
        <header className="app-header">
          <a className="brand" href="/about">
            <img src="/favicon.svg" alt="" />
            <span>harveys</span>
          </a>
          <div className="actions">
            {back && <a className="btn" href={back}>Back to room</a>}
            <a className="btn" href="/tools">Tools</a>
            {toggle}
          </div>
        </header>
        <div className="page-scroll">
          <Suspense fallback={<p className="tools-loading">Loading…</p>}>
            <AboutPage />
          </Suspense>
        </div>
      </div>
    );
  }

  const viewToken = location.pathname.match(/^\/view\/([A-Za-z0-9_-]+)\/?$/)?.[1];
  return <RoomApp viewToken={viewToken} dark={theme === "dark"} toggle={toggle} />;
}

function Header({
  label,
  room,
  peopleCount,
  actions,
}: {
  label: string;
  room?: string | null;
  peopleCount?: number;
  actions: ReactNode;
}) {
  const { canInstall, isOffline, install } = usePwa();
  const [showBig, setShowBig] = useState(false);
  const [showSwitch, setShowSwitch] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "j") {
        e.preventDefault();
        setShowSwitch((v) => !v);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  return (
    <>
      <header className="app-header">
        <a className="brand" href="/">
          <img src="/favicon.svg" alt="" />
          <span>harveys</span>
        </a>
        <button
          type="button"
          className="room room-btn"
          onClick={() => setShowSwitch(true)}
          title="Switch room or jump (Ctrl/Cmd + J)"
        >
          {label}
        </button>
        <button
          type="button"
          className="btn small big-url-trigger"
          onClick={() => setShowBig(true)}
          title="Show link huge on screen with QR code for the class"
        >
          ⛶ Big URL
        </button>
        {isOffline && (
          <span className="net-pill offline" role="status" title="You are offline — cached tools still work">
            Offline
          </span>
        )}
        <div className="actions">
          {canInstall && (
            <button className="btn install-btn" onClick={() => void install()} title="Install harveys as an app for offline use">
              ↓ Install
            </button>
          )}
          {actions}
        </div>
      </header>
      {showBig && (
        <Suspense fallback={null}>
          <BigUrlDialog room={room} peopleCount={peopleCount} onClose={() => setShowBig(false)} />
        </Suspense>
      )}
      {showSwitch && <RoomSwitcher currentPath={label} onClose={() => setShowSwitch(false)} />}
    </>
  );
}

function RoomApp({ viewToken, dark, toggle }: { viewToken?: string; dark: boolean; toggle: ReactNode }) {
  const [room] = useState(() => (viewToken ? null : resolveRoom()));
  const [more, setMore] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [peopleCount, setPeopleCount] = useState(1);
  const path = room ? `/${room}` : `/view/${viewToken}`;

  useEffect(() => {
    if (room) rememberRoom(room);
    try {
      sessionStorage.setItem("class.path", path);
    } catch {
      // Storage may be disabled. Tools still has its default code-room link.
    }
  }, [room, path]);

  return (
    <div className={`app classroom${more ? " expanded" : ""}`}>
      <Header
        label={room ? path : "view only"}
        room={room}
        peopleCount={peopleCount}
        actions={
          <>
            <ShareLinks room={room} path={path} />
            <button className="btn room-more" aria-expanded={more} onClick={() => setMore(!more)}>More</button>
            <span className="room-secondary">
              {room && <button className="btn" onClick={() => setShowNew(true)}>New room</button>}
              <a className="btn" href="/tools">Tools</a>
              <a className="btn room-about" href="/about">About</a>
              {toggle}
            </span>
          </>
        }
      />
      <Suspense fallback={<p className="tools-loading" role="status">Opening room…</p>}>
        <Editor room={room} viewToken={viewToken} dark={dark} onPeopleCount={setPeopleCount} />
      </Suspense>
      {showNew && <NewRoomDialog onClose={() => setShowNew(false)} />}
    </div>
  );
}

function ShareLinks({ room, path }: { room: string | null; path: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [feedback, setFeedback] = useState("");
  const [manualLink, setManualLink] = useState("");
  const [copying, setCopying] = useState(false);

  async function copy(viewOnly: boolean) {
    setCopying(true);
    setFeedback("");
    setManualLink("");
    let link = location.origin + path;
    try {
      if (viewOnly && room) {
        const res = await fetch(`/api/rooms/${room}/view-link`);
        if (!res.ok) throw new Error();
        const { token } = await res.json();
        link = `${location.origin}/view/${token}`;
      }
      try {
        await navigator.clipboard.writeText(link);
        setFeedback(viewOnly ? "View-only link copied." : "Edit link copied.");
      } catch {
        setManualLink(link);
        setFeedback("Select and copy the link below.");
      }
    } catch {
      setFeedback("Couldn’t create the view-only link. Try again.");
    } finally {
      setCopying(false);
    }
  }

  return (
    <>
      <button className="btn primary" onClick={() => {
        setFeedback("");
        setManualLink("");
        dialog.current?.showModal();
      }}>Share</button>
      <dialog className="share-dialog" ref={dialog} aria-labelledby="share-title">
        <h2 id="share-title">Share this room</h2>
        <p>Choose a link to copy.</p>
        <div className="share-choices">
          {room && <button className="btn" disabled={copying} onClick={() => copy(false)}>Can edit</button>}
          <button className="btn" disabled={copying} onClick={() => copy(true)}>Can view</button>
        </div>
        <p role="status">{feedback}</p>
        {manualLink && <input aria-label="Link to copy" readOnly value={manualLink} onFocus={(e) => e.target.select()} />}
        <form method="dialog"><button className="btn">Close</button></form>
      </dialog>
    </>
  );
}
