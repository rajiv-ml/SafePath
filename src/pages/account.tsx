import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { rememberReceipt, statusLabels } from "@/lib/reports";
import "./dashboard.css";
import "./account.css";

type Session = {
  signedIn: boolean;
  clientId: string;
  reports: {
    id: number;
    location: string;
    status: keyof typeof statusLabels;
    at: string;
  }[];
};
type Identity = {
  initialize(options: {
    client_id: string;
    callback: (response: { credential: string }) => void;
  }): void;
  renderButton(element: HTMLElement, options: Record<string, string>): void;
};

const api = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(
  /\/+$/,
  "",
);
async function auth(action: string, credential?: string) {
  const response = await fetch(api + "/auth/" + action, {
    credentials: "include",
    cache: "no-store",
    method: action === "session" ? "GET" : "POST",
    headers: credential ? { "Content-Type": "application/json" } : undefined,
    body: credential ? JSON.stringify({ credential }) : undefined,
  });
  if (!response.ok) throw new Error();
  return response.json();
}

export default function Account() {
  const [session, setSession] = useState<Session>();
  const [error, setError] = useState("");
  const button = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let active = true;
    const refresh = () =>
      auth("session")
        .then((data) => {
          if (active) setSession(data);
        })
        .catch(() => {
          if (active) {
            setSession(undefined);
            setError("Could not load your account. Refresh to try again.");
          }
        });
    refresh();
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
    };
  }, []);
  const clientId = session?.signedIn ? "" : session?.clientId;
  useEffect(() => {
    if (!clientId) return;
    let active = true;
    // Google's local HTTP sign-in setup requires the referring page.
    const referrer = document.createElement("meta");
    if (window.location.protocol === "http:" && window.location.hostname === "localhost") {
      referrer.name = "referrer";
      referrer.content = "no-referrer-when-downgrade";
      document.head.appendChild(referrer);
    }
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.onerror = () =>
      setError("Google sign-in could not load. You can continue as a guest.");
    script.onload = () => {
      if (!button.current || !active) return;
      const id = (
        window as Window & { google?: { accounts: { id: Identity } } }
      ).google?.accounts.id;
      if (!id) {
        setError("Google sign-in is unavailable.");
        return;
      }
      id.initialize({
        client_id: clientId,
        callback: async ({ credential }) => {
          if (!active) return;
          setError("");
          try {
            await auth("google", credential);
            const data: Session = await auth("session");
            if (!data.signedIn) throw new Error();
            if (active) setSession(data);
          } catch {
            if (active)
              setError(
                "Sign-in failed. Check that cookies are enabled and try again.",
              );
          }
        },
      });
      id.renderButton(button.current, {
        type: "standard",
        size: "large",
        theme: "outline",
      });
    };
    document.head.appendChild(script);
    return () => {
      active = false;
      script.remove();
      referrer.remove();
    };
  }, [clientId]);
  async function logout() {
    try {
      await auth("logout");
      rememberReceipt("");
      setSession(
        (current) => current && { ...current, signedIn: false, reports: [] },
      );
      setError("");
    } catch {
      setError("Sign-out failed. Try again before leaving this device.");
    }
  }
  return (
    <div className="sp-dashboard">
      <header className="sp-header">
        <div className="sp-width">
          <Link className="sp-logo" to="/">
            <img src={import.meta.env.BASE_URL + "safepath-160.webp"} alt="" />
            SafePath
          </Link>
          <Link className="sp-text-button" to="/dashboard">
            Dashboard
          </Link>
        </div>
      </header>
      <main className="sp-width sp-account">
        <div className="sp-title">
          <h1>My reports</h1>
          {session?.signedIn && (
            <button className="sp-text-button" onClick={logout}>
              Sign out
            </button>
          )}
        </div>
        <section className="sp-card">
          {error && <p role="alert">{error}</p>}
          {!session && !error && <p>Loading your account…</p>}
          {session &&
            (session.signedIn ? (
              <>
                <h2>Complaint history</h2>
                {session.reports.length === 0 && (
                  <p>Reports submitted while signed in will appear here.</p>
                )}
                <ul>
                  {session.reports.map((report) => (
                    <li key={report.id}>
                      <div>
                        <strong>
                          #{report.id} · {report.location}
                        </strong>
                        <p>Updated {new Date(report.at).toLocaleString()}</p>
                      </div>
                      <span className="sp-status" data-status={report.status}>
                        {statusLabels[report.status]}
                      </span>
                    </li>
                  ))}
                </ul>
                <Link className="sp-primary" to="/dashboard?tab=reporting">
                  Report an issue
                </Link>
              </>
            ) : (
              <>
                <h2>Keep your reports together</h2>
                <p>
                  Sign in to save new complaints to your account. Guest reports
                  stay separate and can be tracked with a private receipt code.
                </p>
                {clientId ? (
                  <div ref={button} />
                ) : (
                  <p>Google sign-in is currently unavailable.</p>
                )}
                <Link className="sp-primary" to="/dashboard?tab=reporting">
                  Report or track as a guest
                </Link>
              </>
            ))}
        </section>
      </main>
    </div>
  );
}
