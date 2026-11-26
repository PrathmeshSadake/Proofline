import { FormEvent, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { AuthLayout } from "./AuthLayout";
import { authClient, homeForRole } from "./auth";
import { PasswordField } from "./PasswordField";

export function SignIn() {
  const navigate = useNavigate();
  const { data: session, isPending } = authClient.useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  if (isPending) return <main><p className="empty">Checking your session…</p></main>;
  if (session) return <Navigate to={homeForRole(session.user.role)} replace />;

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setPending(true);
    setError("");
    const result = await authClient.signIn.email({ email, password });
    setPending(false);
    if (result.error) {
      setError(result.error.message ?? "Could not sign in.");
      return;
    }
    navigate(homeForRole(result.data?.user.role));
  }

  return (
    <AuthLayout>
      <p className="kicker">Proofline</p>
      <h1>Sign in</h1>
      <p className="lede">Use the account you created for your role.</p>
      <form onSubmit={onSubmit}>
        <label>
          Email
          <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        <PasswordField
          autoComplete="current-password"
          value={password}
          onChange={setPassword}
        />
        {error ? <p className="error">{error}</p> : null}
        <button type="submit" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
      </form>
      <p className="switch">
        No account yet? <Link to="/sign-up">Create one</Link>
      </p>
    </AuthLayout>
  );
}
