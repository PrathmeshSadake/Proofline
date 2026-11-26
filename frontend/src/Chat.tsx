import { FormEvent, useEffect, useRef, useState } from "react";
import { Navigate } from "react-router-dom";
import { authClient } from "./auth";
import { Navbar } from "./Navbar";

type Source = {
  section: string;
  page: number | null;
  sourceUri: string;
};

type ChatReply = {
  answer: string;
  sources: Source[];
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

export function Chat() {
  const { data: session, isPending } = authClient.useSession();
  const [messages, setMessages] = useState<Message[]>([]);
  const [question, setQuestion] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const threadRef = useRef<HTMLDivElement>(null);
  const role = session?.user.role ?? "employee";
  const prompts = QUESTIONS[role] ?? QUESTIONS.employee;

  useEffect(() => {
    const node = threadRef.current;
    if (!node) return;
    node.scrollTop = node.scrollHeight;
  }, [messages, pending]);

  if (isPending) return <main><p className="empty">Checking your session…</p></main>;
  if (!session) return <Navigate to="/sign-in" replace />;

  async function ask(text: string) {
    const trimmed = text.trim();
    if (!trimmed || pending) return;
    setQuestion("");
    setError("");
    setPending(true);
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
      });
      if (response.status === 404) {
        throw new Error("The chat API is not available yet. Add POST /api/chat, then ask again.");
      }
      if (response.status === 401) {
        throw new Error("Your session expired. Sign in again.");
      }
      if (!response.ok) {
        throw new Error("The chat API returned an error.");
      }
      const reply = (await response.json()) as ChatReply;
      setMessages((current) => [
        ...current,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: reply.answer,
          sources: reply.sources ?? [],
        },
      ]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not ask that question.");
    } finally {
      setPending(false);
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
          <h1>Ask</h1>

          <section className="prompts" aria-label="Questions to try">
            {prompts.map((prompt) => (
              <button key={prompt} type="button" className="prompt" disabled={pending} onClick={() => void ask(prompt)}>
                {prompt}
              </button>
            ))}
          </section>

          {messages.length === 0 ? (
            <p className="empty">Ask a question, or use one of the prompts above.</p>
          ) : (
            messages.map((message) => (
              <article key={message.id} className={message.role === "user" ? "bubble mine" : "bubble"}>
                <p>{message.text}</p>
                {message.sources && message.sources.length > 0 ? (
                  <ul>
                    {message.sources.map((source) => (
                      <li key={`${source.sourceUri}-${source.page ?? "x"}`}>
                        {source.section}
                        {source.page ? ` · p. ${source.page}` : ""} · {source.sourceUri}
                      </li>
                    ))}
                  </ul>
                ) : null}
              </article>
            ))
          )}
        </div>

        {error ? <p className="error">{error}</p> : null}

        <form className="composer" onSubmit={onSubmit}>
          <input
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
            placeholder="Ask about the documents you can see"
            disabled={pending}
          />
          <button type="submit" disabled={pending || question.trim().length === 0}>
            {pending ? "Asking…" : "Ask"}
          </button>
        </form>
      </main>
    </div>
  );
}
