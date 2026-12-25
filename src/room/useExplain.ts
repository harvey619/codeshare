import { useState } from "react";
import { languageOf } from "../../shared/files";
import { LIMITS } from "../../shared/limits";
import type { PanelTab } from "./BottomPanel";

/** One answer from the AI. No question means it was the Explain button. */
export type ExplainTurn = { question: string; text: string };
export type ExplainState = { file: string; turns: ExplainTurn[]; busy: boolean; error: string | null } | null;

export function useExplain(apiBase: string, canExplain: boolean, setPanel: (t: PanelTab) => void) {
  const [explain, setExplain] = useState<ExplainState>(null);

  /** Explain the code, or answer a question about it. Resolves to whether an answer arrived. */
  async function explainCode(text: string, file: string, question = ""): Promise<boolean> {
    if (!canExplain || explain?.busy) return false;
    setPanel("explain");
    const earlier = question ? (explain?.turns ?? []) : [];
    if (!text.trim()) {
      setExplain({ file, turns: earlier, busy: false, error: "There's no code to explain yet." });
      return false;
    }
    // A follow-up like "why?" needs the last answer, but only if it was about this file.
    const last = explain?.file === file ? earlier.at(-1) : undefined;
    const previous = last ? `${last.question ? `Question: ${last.question}\n` : ""}Answer: ${last.text}` : "";
    const show = (answer: string, busy: boolean) =>
      setExplain({ file, turns: [...earlier, { question, text: answer }], busy, error: null });
    show("", true);
    try {
      const res = await fetch(`${apiBase}/explain`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: text, language: languageOf(file), file,
          ...(question && { question, previous: previous.slice(-LIMITS.previousChars) }),
        }),
      });
      if (!res.ok || !res.body) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error ?? "Couldn't get an explanation");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let all = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        all += decoder.decode(value, { stream: true });
        show(all, true);
      }
      if (!all) throw new Error("The AI returned nothing. Try again.");
      show(all, false);
      return true;
    } catch (err) {
      setExplain({ file, turns: earlier, busy: false, error: err instanceof Error ? err.message : "Couldn't get an explanation" });
      return false;
    }
  }

  return { explain, explainCode };
}
