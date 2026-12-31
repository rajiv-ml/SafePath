import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";

type Nearby = {
  radius: number;
  matches: { id: number; road: string; city: string; meters: number }[];
};

export function NearbyReports({
  latitude,
  longitude,
}: {
  latitude: string;
  longitude: string;
}) {
  const [result, setResult] = useState<Nearby>();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const request = useRef<AbortController>();
  useEffect(() => () => request.current?.abort(), []);
  const valid =
    latitude &&
    longitude &&
    Math.abs(Number(latitude)) <= 90 &&
    Math.abs(Number(longitude)) <= 180;

  async function check() {
    const controller = new AbortController();
    request.current = controller;
    const timer = setTimeout(() => controller.abort(), 10000);
    setBusy(true);
    setFailed(false);
    setResult(undefined);
    try {
      const api = (
        import.meta.env.VITE_API_URL || "http://localhost:8000"
      ).replace(/\/+$/, "");
      const response = await fetch(api + "/reports/nearby", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          latitude: Number(latitude),
          longitude: Number(longitude),
        }),
        signal: controller.signal,
      });
      if (!response.ok) throw new Error();
      const data = await response.json();
      if (!Array.isArray(data?.matches)) throw new Error();
      setResult(data);
    } catch {
      setFailed(true);
    } finally {
      clearTimeout(timer);
      setBusy(false);
    }
  }

  if (!valid) return null;
  return (
    <div className="rp-nearby">
      <button
        type="button"
        className="sp-text-button"
        disabled={busy}
        onClick={check}
      >
        {busy ? "Checking nearby reports..." : "Check for nearby reports"}
      </button>
      <div role="status">
        {failed && <p>Nearby reports are unavailable. You can still submit.</p>}
        {result &&
          (result.matches.length ? (
            <>
              <p>
                Public map pins within 1 km. Locations are approximate. Open a report in a
                new tab to compare. You can still submit a separate issue.
              </p>
              <ul>
                {result.matches.map((item) => (
                  <li key={item.id}>
                    <Link
                      target="_blank"
                      rel="noopener"
                      to={"/dashboard?source=public&report=" + item.id}
                    >
                      {item.road}, {item.city} (pin ~{Math.round(item.meters)} m away)
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <p>No open public map pins within 1 km.</p>
          ))}
      </div>
    </div>
  );
}
