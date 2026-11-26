import { FormEvent, useEffect, useRef, useState } from "react";
import { Navigate } from "react-router-dom";
import { authClient } from "./auth";
import { Navbar } from "./Navbar";

type Source = {
  section: string;
  page: number | null;
  sourceUri: string;
};

type Message = {
  id: string;
  role: "user" | "assistant";
  text: string;
  sources?: Source[];
};

const QUESTIONS: Record<string, string[]> = {
  employee: [
    "How many days of paid time off do full-time employees get?",
    "What is the hotel cap per night in Austin?",
    "How do I reset a locked Northline password?",
    "What is Maya Chen's salary?",
  ],
  hr: [
    "What is Maya Chen's salary and employee id?",
    "What is Omar Farouk's annual quota?",
    "What shift does Chris Dalton work in Denver?",
    "What is Anita Desai's salary?",
  ],
  admin: [
    "What price did the board approve for Pixel Forge?",
    "What is the 2026 operating budget?",
    "What is Anita Desai's salary, and when did her performance plan start?",
    "How many days of paid time off do employees get?",
  ],
};

function MessageRow({ message, initial }: { message: Message; initial: string }) {
  const [open, setOpen] = useState(false);
  const mine = message.role === "user";
  const sources = message.sources ?? [];
  return (
    <div className={mine ? "turn mine" : "turn"}>
      <span className="avatar" aria-hidden="true">{mine ? initial : "AI"}</span>
      <article className={mine ? "bubble mine" : "bubble"}>
        <p>{message.text}</p>
        {sources.length > 0 ? (
          <>
            <button type="button" className="source-tag" aria-expanded={open} onClick={() => setOpen((current) => !current)}>
              source
            </button>
            {open ? (
              <ul>
                {sources.map((source) => (
                  <li key={`${source.sourceUri}-${source.page ?? "x"}`}>
                    {source.section}
                    {source.page ? ` · p. ${source.page}` : ""} · {source.sourceUri}
                  </li>
                ))}
              </ul>
            ) : null}
          </>
        ) : null}
      </article>
    </div>
  );
}

export function Chat() {
  const { data: session, isPending } = authClient.useSession();
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [error, setError] = useState("");
  const threadRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const role = session?.user.role ?? "employee";
  const prompts = QUESTIONS[role] ?? QUESTIONS.employee;

  useEffect(() => {
    const node = threadRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [messages, pending, thinking]);

  useEffect(() => {
    function onNewChat() {
      abortRef.current?.abort();
      abortRef.current = null;
      setMessages([]);
      setQuestion("");
      setError("");
      setPending(false);
      setThinking(false);
    }
    window.addEventListener("proofline-new-chat", onNewChat);
    return () => window.removeEventListener("proofline-new-chat", onNewChat);
  }, []);

  if (isPending) return <main><p className="empty">Checking your session…</p></main>;
  if (!session) return <Navigate to="/sign-in" replace />;

  async function ask(text: string) {
    const trimmed = text.trim();
    if (!trimmed || pending) return;
    const assistantId = crypto.randomUUID();
    const controller = new AbortController();
    abortRef.current = controller;
    const alive = () => !controller.signal.aborted;
    setQuestion("");
    setError("");
    setPending(true);
    setThinking(true);
    setMessages((current) => [
      ...current,
      { id: crypto.randomUUID(), role: "user", text: trimmed },
    ]);

    try {
      const response = await fetch("/api/chat", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: trimmed }),
        signal: controller.signal,
      });
      if (response.status === 401) {
        throw new Error("Your session expired. Sign in again.");
      }
      if (!response.ok || !response.body) {
        let message = "The chat API returned an error.";
        try {
          const body = (await response.json()) as { error?: string };
          if (body.error) message = body.error;
        } catch {
          message = "The chat API returned an error.";
        }
        throw new Error(message);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let started = false;
      const apply = (event: { type?: string; text?: string; sources?: Source[]; message?: string }) => {
        if (event.type === "token" && event.text) {
          const piece = event.text;
          if (!alive()) return;
          if (!started) {
            started = true;
            setThinking(false);
            setMessages((current) => [
              ...current,
              { id: assistantId, role: "assistant", text: piece },
            ]);
            return;
          }
          if (!alive()) return;
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantId ? { ...message, text: message.text + piece } : message,
            ),
          );
        }
        if (event.type === "sources" && started && alive()) {
          setMessages((current) =>
            current.map((message) =>
              message.id === assistantId ? { ...message, sources: event.sources ?? [] } : message,
            ),
          );
        }
        if (event.type === "error") {
          throw new Error(event.message || "Could not answer that question.");
        }
      };

      for (;;) {
        const step = await reader.read();
        if (step.done) break;
        buffer += decoder.decode(step.value, { stream: true }).replace(/\r\n/g, "\n");
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";
        for (const part of parts) {
          const line = part.split("\n").find((item) => item.startsWith("data: "));
          if (!line) continue;
          apply(JSON.parse(line.slice(6)) as { type?: string; text?: string; sources?: Source[]; message?: string });
        }
      }
      if (alive() && !started) throw new Error("The chat API returned an empty answer.");
    } catch (caught) {
      if (caught instanceof Error && caught.name === "AbortError") return;
      if (!controller.signal.aborted) {
        setThinking(false);
        setError(caught instanceof Error ? caught.message : "Could not ask that question.");
      }
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setPending(false);
        setThinking(false);
      }
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void ask(question);
  }

  return (
    <div className="chat-shell">
      <Navbar />
      <main className="chat-page">
        <div className="thread" ref={threadRef} aria-live="polite">
          {messages.length === 0 ? (
            <>
              <h1>Ask</h1>
              <section className="prompts" aria-label="Questions to try">
                {prompts.map((prompt) => (
                  <button key={prompt} type="button" className="prompt" disabled={pending} onClick={() => void ask(prompt)}>
                    {prompt}
                  </button>
                ))}
              </section>
              <p className="empty">Ask a question, or use one of the prompts above.</p>
            </>
          ) : (
            messages.map((message) => (
              <MessageRow
                key={message.id}
                message={message}
                initial={(session.user.name || "You").slice(0, 1).toUpperCase()}
              />
            ))
          )}
          {thinking ? (
            <div className="turn">
              <span className="avatar" aria-hidden="true">AI</span>
              <p className="thinking">Thinking…</p>
            </div>
          ) : null}
        </div>

        {error ? <p className="error">{error}</p> : null}

        <form className="composer" onSubmit={onSubmit}>
          <input
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ask about the documents you can see"
            disabled={pending}
          />
        </form>
      </main>
    </div>
  );
}
