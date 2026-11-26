import { FormEvent, useState } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { AuthLayout } from "./AuthLayout";
import { authClient, homeForRole } from "./auth";
import { PasswordField } from "./PasswordField";

export function SignUp() {
  const navigate = useNavigate();
  const { data: session, isPending } = authClient.useSession();
  const [name, setName] = useState("");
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
    const result = await authClient.signUp.email({
      name,
      email,
      password,
    });
    setPending(false);
    if (result.error) {
      setError(result.error.message ?? "Could not create the account.");
      return;
    }
    navigate("/chat");
  }

  return (
    <AuthLayout>
      <p className="kicker">Proofline</p>
      <h1>Create an account</h1>
      <p className="lede">New accounts start as an employee.</p>
      <form onSubmit={onSubmit}>
        <label>
          Name
          <input value={name} onChange={(event) => setName(event.target.value)} required />
        </label>
        <label>
          Email
          <input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required />
        </label>
        <PasswordField
          autoComplete="new-password"
          minLength={8}
          value={password}
          onChange={setPassword}
        />
        {error ? <p className="error">{error}</p> : null}
        <button type="submit" disabled={pending}>{pending ? "Creating…" : "Create account"}</button>
      </form>
      <p className="switch">
        Already have an account? <Link to="/sign-in">Sign in</Link>
      </p>
    </AuthLayout>
  );
}
