import { useEffect, useRef, useState } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { authClient, homeForRole } from "./auth";

export function Navbar() {
  const { data: session } = authClient.useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const [open, setOpen] = useState(false);
  const accountRef = useRef<HTMLDivElement>(null);
  const name = session?.user.name ?? "Account";
  const email = session?.user.email ?? "";
  const role = session?.user.role ?? "";

  useEffect(() => {
    if (!open) return;
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    function onPointer(event: MouseEvent) {
      if (!accountRef.current?.contains(event.target as Node)) setOpen(false);
    }
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onPointer);
    };
  }, [open]);

  return (
    <header className="topbar">
      <div className="topbar-inner">
        <NavLink to={homeForRole(role)} className="brand">Proofline</NavLink>
        <nav>
          {role === "admin" ? <NavLink to="/" end>Inbox</NavLink> : null}
          <button
            type="button"
            className="new-chat"
            onClick={() => {
              if (location.pathname === "/chat") {
                window.dispatchEvent(new Event("proofline-new-chat"));
                return;
              }
              navigate("/chat");
            }}
          >
            <svg viewBox="0 0 16 16" aria-hidden="true">
              <path d="M8 2.5v11M2.5 8h11" />
            </svg>
            New chat
          </button>
          <div className="account" ref={accountRef}>
            <button
              type="button"
              className="account-trigger"
              aria-expanded={open}
              onClick={() => setOpen((current) => !current)}
            >
              <span className="avatar" aria-hidden="true">{name.slice(0, 1)}</span>
              {name}
            </button>
            {open ? (
              <div className="account-menu">
                <div className="account-id">
                  <strong>{name}</strong>
                  <span>{email}</span>
                  <span className="account-role">{role}</span>
                </div>
                <button type="button" className="menu-item" onClick={() => void authClient.signOut()}>
                  Sign out
                </button>
              </div>
            ) : null}
          </div>
        </nav>
      </div>
    </header>
  );
}
