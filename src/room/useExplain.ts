import { useState } from "react";
import { languageOf } from "../../shared/files";
import type { PanelTab } from "./BottomPanel";

export type ExplainState = { text: string; busy: boolean; error: string | null } | null;

export function useExplain(apiBase: string, canExplain: boolean, setPanel: (t: PanelTab) => void) {
  const [explain, setExplain] = useState<ExplainState>(null);

  async function explainCode(text: string, fileName: string) {
    if (!canExplain) return;
    setPanel("explain");
    if (!text.trim()) {
      setExplain({ text: "", busy: false, error: "There's no code to explain yet." });
      return;
    }
    setExplain({ text: "", busy: true, error: null });
    try {
      const res = await fetch(`${apiBase}/explain`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: text, language: languageOf(fileName), file: fileName }),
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
        setExplain({ text: all, busy: true, error: null });
      }
      setExplain({ text: all, busy: false, error: all ? null : "The AI returned nothing. Try again." });
    } catch (err) {
      setExplain({ text: "", busy: false, error: err instanceof Error ? err.message : "Couldn't get an explanation" });
    }
  }

  return { explain, explainCode };
}
