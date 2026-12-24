import { useEffect, useRef } from "react";
import type { PygameView } from "./pygameView";

export default function PygameStage({ view, className = "" }: { view: PygameView; className?: string }) {
  const host = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = host.current!;
    el.append(view.stage);
    view.focus();
    return () => view.stage.remove();
  }, [view]);
  return <div ref={host} className={`turtle-host ${className}`} />;
}
