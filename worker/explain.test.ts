import { describe, expect, it } from "vitest";
import { LIMITS } from "../shared/limits";
import { ASK_PROMPT, EXPLAIN_PROMPT, explainMessages, parseExplain } from "./explain";

const code = "for i in range(3):\n    print(i)";

describe("parseExplain", () => {
  it("accepts code on its own", () => {
    expect(parseExplain({ code, language: "Python", file: "a.py" })).toEqual({
      code, language: "Python", file: "a.py", question: "", previous: "",
    });
  });

  it("trims the question and keeps only the end of a long previous answer", () => {
    const parsed = parseExplain({ code, question: "  why?  ", previous: "x".repeat(5000) + "end" });
    if ("error" in parsed) throw new Error(parsed.error);
    expect(parsed.question).toBe("why?");
    expect(parsed.previous).toHaveLength(LIMITS.previousChars);
    expect(parsed.previous.endsWith("end")).toBe(true);
  });

  it("refuses missing code, too much code and a long question", () => {
    expect(parseExplain({ code: " " })).toMatchObject({ status: 400 });
    expect(parseExplain(null)).toMatchObject({ status: 400 });
    expect(parseExplain({ code: "x".repeat(LIMITS.explainChars + 1) })).toMatchObject({ status: 413 });
    expect(parseExplain({ code, question: "x".repeat(LIMITS.questionChars + 1) })).toMatchObject({ status: 413 });
  });
});

describe("explainMessages", () => {
  const base = { code, language: "Python", file: "a.py", question: "", previous: "" };

  it("explains when there's no question", () => {
    const [system, user] = explainMessages(base);
    expect(system).toEqual({ role: "system", content: EXPLAIN_PROMPT });
    expect(user.content).toContain("Explain this Python from a.py");
    expect(user.content).toContain(code);
  });

  it("answers a question with the code and the last answer beside it", () => {
    const [system, user] = explainMessages({ ...base, question: "Why does it stop at 2?", previous: "It prints numbers." });
    expect(system).toEqual({ role: "system", content: ASK_PROMPT });
    expect(user.content).toContain(code);
    expect(user.content).toContain("It prints numbers.");
    expect(user.content.trimEnd().endsWith("Why does it stop at 2?")).toBe(true);
  });
});
