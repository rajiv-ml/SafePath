import { useState } from "react";
import { Link } from "react-router-dom";
import { ArrowUpRight } from "lucide-react";
import { cities, useReports, type PublicReport } from "@/lib/road-reports";
import { StatusBadge } from "../map/interactive-map";

export function MunicipalAlertSystem({ data }: { data?: PublicReport[] } = {}) {
  const { reports, error, refresh } = useReports(data);
  const [city, setCity] = useState("");
  const open = reports?.filter(
    (r) => (!city || city === r.city) && ["submitted", "reviewing"].includes(r.status),
  );
  return (
    <section className="sp-card sp-pad sp-alerts">
      <div className="sp-panel-heading">
        <h2>Open road reports</h2>
        <select aria-label="Filter city" value={city} onChange={(e) => setCity(e.target.value)}>
          <option value="">All cities</option>
          {cities.map((name) => (
            <option key={name}>{name}</option>
          ))}
        </select>
      </div>
      {error ? (
        <button className="sp-text-button" onClick={refresh}>
          Reports unavailable. Retry
        </button>
      ) : !open ? (
        <p>Loading reports…</p>
      ) : open.length === 0 ? (
        <p>No open public reports{city ? " in " + city : ""}.</p>
      ) : (
        open.map((item) => (
          <article key={item.id}>
            <div>
              <h3>{item.road}</h3>
              <small>
                {item.city} · {new Date(item.at).toLocaleDateString()}
              </small>
            </div>
            <StatusBadge status={item.status} />
            <Link className="sp-text-button" to={"/dashboard?report=" + item.id}>
              View report <ArrowUpRight size={17} />
            </Link>
          </article>
        ))
      )}
    </section>
  );
}
