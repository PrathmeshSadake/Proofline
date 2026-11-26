import { useEffect, useState } from "react";
import { Navigate } from "react-router-dom";
import { authClient } from "./auth";
import { Navbar } from "./Navbar";

type Health = {
  ok: boolean;
  checks: { postgres: boolean; redis: boolean; qdrant: boolean };
};

type DocumentRow = {
  doc_id: string;
  filename: string;
  status: string;
  sensitivity: string | null;
  acl_roles: string[] | null;
  size_bytes: number | null;
  updated_at: string;
};

export function App() {
  const { data: session, isPending } = authClient.useSession();
  const [health, setHealth] = useState<Health | null>(null);
  const [documents, setDocuments] = useState<DocumentRow[]>([]);
  const [error, setError] = useState("");

  const isAdmin = session?.user.role === "admin";

  useEffect(() => {
    if (!isAdmin) return;
    let stopped = false;

    async function load() {
      try {
        const [healthResponse, documentsResponse] = await Promise.all([
          fetch("/api/health", { credentials: "include" }),
          fetch("/api/documents", { credentials: "include" }),
        ]);
        if (!healthResponse.ok || !documentsResponse.ok) {
          throw new Error("API returned an error");
        }
        const nextHealth = (await healthResponse.json()) as Health;
        const nextDocuments = (await documentsResponse.json()) as DocumentRow[];
        if (!stopped) {
          setHealth(nextHealth);
          setDocuments(nextDocuments);
          setError("");
        }
      } catch {
        if (!stopped) setError("The API is not reachable.");
      }
    }

    load();
    const timer = setInterval(load, 3000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [isAdmin]);

  if (isPending) return <main><p className="empty">Checking your session…</p></main>;
  if (!session) return <Navigate to="/sign-in" replace />;
  if (!isAdmin) return <Navigate to="/chat" replace />;

  return (
    <>
    <Navbar />
    <main className="inbox-page">
      <header>
        <h1>Document inbox</h1>
        <p className="lede">
          Every file the inbox has picked up, and whether it was indexed.
        </p>
      </header>

      {error ? <p className="error">{error}</p> : null}

      <section>
        <h2>Services</h2>
        <ul className="checks">
          <Check name="Postgres" on={health?.checks.postgres} />
          <Check name="Redis" on={health?.checks.redis} />
          <Check name="Qdrant" on={health?.checks.qdrant} />
        </ul>
      </section>

      <section>
        <h2>Documents</h2>
        {documents.length === 0 ? (
          <p className="empty">No documents yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>File</th>
                <th>Who can ask</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {documents.map((document) => (
                <tr key={document.doc_id}>
                  <td>{document.filename}</td>
                  <td>{(document.acl_roles ?? []).join(", ") || "—"}</td>
                  <td>{document.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </main>
    </>
  );
}

function Check({ name, on }: { name: string; on?: boolean }) {
  return (
    <li>
      <span className={on ? "dot on" : "dot"} />
      {name}
    </li>
  );
}
