import { ReactNode } from "react";

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="auth-screen">
      <aside className="auth-art" aria-hidden="true">
        <AuthGraphic />
      </aside>
      <main className="auth">
        <div className="auth-panel">{children}</div>
      </main>
    </div>
  );
}

function AuthGraphic() {
  return (
    <div className="auth-art-inner">
      <p className="auth-art-kicker">Proofline</p>
      <svg className="auth-art-svg" viewBox="0 0 420 460" role="img">
        <title>Cited answers from company documents</title>
        <g transform="rotate(-7 150 210)">
          <rect x="36" y="70" width="230" height="300" rx="8" fill="#e7e5e4" />
        </g>
        <g transform="rotate(4 230 220)">
          <rect x="110" y="48" width="250" height="330" rx="8" fill="#f6f3ee" />
          <rect x="136" y="78" width="92" height="10" rx="2" fill="#1c1917" />
          <rect x="136" y="108" width="190" height="6" rx="2" fill="#d6d3d1" />
          <rect x="136" y="124" width="168" height="6" rx="2" fill="#d6d3d1" />
          <rect x="136" y="140" width="180" height="6" rx="2" fill="#d6d3d1" />
          <rect x="136" y="172" width="190" height="6" rx="2" fill="#d6d3d1" />
          <rect x="136" y="188" width="150" height="6" rx="2" fill="#a3b18a" />
          <rect x="136" y="204" width="176" height="6" rx="2" fill="#d6d3d1" />
          <rect x="136" y="236" width="120" height="22" rx="4" fill="#1c1917" />
          <text x="148" y="251" fill="#f6f3ee" fontSize="12" fontFamily="ui-sans-serif, system-ui, sans-serif">
            S1 · page 4
          </text>
          <rect x="136" y="278" width="190" height="6" rx="2" fill="#d6d3d1" />
          <rect x="136" y="294" width="140" height="6" rx="2" fill="#d6d3d1" />
        </g>
      </svg>
      <p className="auth-art-caption">Answers stay inside the documents your role can see.</p>
    </div>
  );
}
