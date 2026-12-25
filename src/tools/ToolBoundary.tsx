import { Component, useEffect, type ReactNode } from "react";
import { usePwa } from "../pwa";
import { ToolLoadError } from "./registry";

/** Shows a message when a tool's code can't be downloaded. Bugs inside a tool still throw. */
export default class ToolBoundary extends Component<{ children: ReactNode }, { error: unknown }> {
  state = { error: null as unknown };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  render() {
    const { error } = this.state;
    if (error instanceof ToolLoadError) return <ToolUnavailable />;
    if (error) throw error;
    return this.props.children;
  }
}

function ToolUnavailable() {
  const { isOffline } = usePwa();

  // Reload rather than re-render: React and the browser both remember a failed import.
  useEffect(() => {
    const retry = () => location.reload();
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, []);

  return (
    <div className="tool-unavailable" role="alert">
      <p>
        <strong>{isOffline ? "You're offline." : "This tool didn't load."}</strong>{" "}
        {isOffline ? "Open this tool once while online to use it offline." : "Check your connection and try again."}
      </p>
      <div>
        <button className="btn primary" onClick={() => location.reload()}>Try again</button>
        <a className="btn" href="/tools">All tools</a>
      </div>
    </div>
  );
}
