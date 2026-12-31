import { useEffect, useState, type FormEvent } from "react";
import { ArrowRight, Check, Copy, MapPin, RefreshCw } from "lucide-react";
import { checkStatus, Receipt, receiptPattern, rememberReceipt, statusLabels } from "@/lib/reports";

export function CopyButton({ text, label }: { text: string; label: string }) {
  const [message, setMessage] = useState("");
  useEffect(() => setMessage(""), [text]);
  return (
    <>
      <button
        className="sp-text-button"
        type="button"
        disabled={!text}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setMessage("Copied");
          } catch {
            setMessage("Select the text and copy it manually.");
          }
        }}
      >
        {message === "Copied" ? <Check size={17} /> : <Copy size={17} />}
        {message === "Copied" ? message : label}
      </button>
      {message && message !== "Copied" && <small role="status">{message}</small>}
    </>
  );
}

export function ReportTracker({ initialCode }: { initialCode: string }) {
  const [code, setCode] = useState(initialCode);
  const [result, setResult] = useState<Receipt>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(initialCode);

  function edit(value: string) {
    setCode(value);
    setResult(undefined);
    setError("");
  }

  async function track(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setResult(undefined);
    if (!receiptPattern.test(code.trim())) {
      setError("Enter the full receipt code, including SP-.");
      return;
    }
    setBusy(true);
    try {
      setResult(await checkStatus(code.trim()));
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="sp-card sp-pad rp-track">
      <svg className="rp-route" aria-hidden="true" viewBox="0 0 180 130" fill="none">
        <path d="M18 -12C25 50 178 6 117 78Q80 123 201 106" stroke="#427b60" strokeWidth="29" />
        <path
          d="M18 -12C25 50 178 6 117 78Q80 123 201 106"
          stroke="#a1c6a8"
          strokeWidth="2"
          strokeDasharray="8 6"
        />
        <MapPin
          x="102"
          y="35"
          width="40"
          height="40"
          fill="#cef48b"
          color="#103c2b"
          strokeWidth={1.6}
        />
      </svg>
      <h2>Track a report</h2>
      <p>Check the latest status with your SafePath receipt.</p>
      <form onSubmit={track}>
        <label className="sp-field">
          Receipt code
          <input
            id="receipt-code"
            value={code}
            autoCapitalize="off"
            autoComplete="off"
            spellCheck={false}
            onChange={(e) => edit(e.target.value)}
            disabled={busy}
            placeholder="SP-…"
            maxLength={64}
            required
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <div className="rp-track-actions">
          <button className="sp-primary" disabled={busy}>
            {busy ? "Checking…" : result ? "Refresh status" : "Check status"}
            {result ? <RefreshCw size={17} /> : <ArrowRight size={18} />}
          </button>
          {saved && (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                if (code !== saved) edit(saved);
                else {
                  rememberReceipt("");
                  setSaved("");
                  edit("");
                }
              }}
            >
              {code === saved ? "Forget code" : "Use last code"}
            </button>
          )}
        </div>
      </form>
      {result && (
        <ol aria-label="Status history" aria-live="polite">
          {result.events.map(({ status, at }, i) => (
            <li key={i}>
              <Check size={17} aria-hidden="true" />
              <strong>{statusLabels[status]}</strong>
              <time dateTime={at}>
                {new Date(at).toLocaleString(undefined, {
                  dateStyle: "medium",
                  timeStyle: "short",
                })}
              </time>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}
