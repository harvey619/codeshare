import { useEffect, useRef, useState } from "react";
import { LIMITS } from "../../shared/limits";
import { Markdown } from "./markdown";
import type { ExplainState } from "./useExplain";

type Props = { explain: ExplainState; canAsk: boolean; onAsk: (question: string) => Promise<boolean> };

export default function ExplainPanel({ explain, canAsk, onAsk }: Props) {
  const [question, setQuestion] = useState("");
  const latest = useRef<HTMLDivElement>(null);
  const turns = explain?.turns ?? [];
  const busy = !!explain?.busy;

  // Bring a new question to the top, then leave the scroll alone while the answer arrives.
  useEffect(() => {
    if (turns.length > 1) latest.current?.scrollIntoView({ block: "start" });
  }, [turns.length]);

  async function ask() {
    const q = question.trim();
    if (!q || busy) return;
    // Clear it only once answered, so a failed question can be sent again.
    if (await onAsk(q)) setQuestion((now) => (now.trim() === q ? "" : now));
  }

  return (
    <div className="panel-body ask">
      <div className="explain" aria-live="polite" aria-busy={busy}>
        {turns.map((t, i) => {
          const isLatest = i === turns.length - 1;
          return (
            <div key={i} ref={isLatest ? latest : undefined} className={`explain-turn${isLatest && t.question ? " latest" : ""}`}>
              {t.question && <p className="explain-q">{t.question}</p>}
              {t.text && <Markdown text={t.text} />}
              {isLatest && busy && <p className="side-note">{t.text ? "…" : "Thinking…"}</p>}
              {isLatest && !busy && (
                <p className="side-note">Written by an AI model. It can be wrong, so check it against the code.</p>
              )}
            </div>
          );
        })}
        {explain?.error && <p className="side-note error" role="alert">{explain.error}</p>}
        {!explain && (
          <p className="side-note">Press Explain for a walkthrough, or ask a question. Select some code first to ask about just that part.</p>
        )}
      </div>
      {canAsk && (
        <form className="ask-form" onSubmit={(e) => { e.preventDefault(); void ask(); }}>
          <input
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            maxLength={LIMITS.questionChars}
            placeholder="Ask about this code, e.g. why does my loop skip the first one?"
            aria-label="Ask about this code"
            autoComplete="off"
          />
          <button className="btn small" disabled={busy || !question.trim()}>Ask</button>
        </form>
      )}
    </div>
  );
}
