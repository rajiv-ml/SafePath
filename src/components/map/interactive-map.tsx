import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ChevronRight,
  MapPin,
  Search,
  RefreshCw,
} from "lucide-react";
import {
  cities,
  useReports,
  type PublicReport,
  type City,
} from "@/lib/road-reports";
import { demoReports } from "@/lib/demo-reports";
import { statusLabels } from "@/lib/reports";
import { RoadMap } from "./deferred-road-map";

export function StatusBadge({ status }: { status: PublicReport["status"] }) {
  return (
    <span className="sp-status" data-status={status}>
      {statusLabels[status]}
    </span>
  );
}

export function InteractiveMap({ data }: { data?: PublicReport[] } = {}) {
  const [params, setParams] = useSearchParams();
  // Existing report links from alerts always refer to public submissions.
  const demo =
    !data &&
    (params.get("source") === "demo" ||
      (!params.has("source") && !params.has("report")));
  const source = demo ? "demo" : "public";
  const { reports, error, refresh } = useReports(
    data ?? (demo ? demoReports : undefined),
  );
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const selected = reports?.find(
    (item) => String(item.id) === params.get("report"),
  );
  const city =
    selected?.city ??
    cities.find((c) => c === params.get("city")) ??
    "Bengaluru";
  const cityReports = useMemo(
    () => reports?.filter((item) => item.city === city) ?? [],
    [reports, city],
  );
  const visible = useMemo(
    () =>
      cityReports.filter(
        (item) =>
          (filter === "all" || filter === item.status) &&
          item.road.toLowerCase().includes(query.trim().toLowerCase()),
      ),
    [cityReports, filter, query],
  );
  const detail = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (selected) detail.current?.focus();
  }, [selected]);
  function reset(next: City, value = "all", nextSource = source) {
    setQuery("");
    setFilter(value);
    setParams({ city: next, source: nextSource }, { replace: true });
  }
  function select(item?: PublicReport) {
    setParams(
      item ? { city, source, report: String(item.id) } : { city, source },
      { replace: true },
    );
  }
  return (
    <>
      <div className="sp-toolbar">
        <div className="city-bar" role="group" aria-label="City">
          {cities.map((name) => (
            <button
              key={name}
              aria-pressed={city === name}
              onClick={() => reset(name)}
            >
              {name}
            </button>
          ))}
        </div>
        {!demo && (
          <button className="sp-text-button" onClick={refresh}>
            <RefreshCw size={16} />
            Refresh
          </button>
        )}
      </div>
      {!data && (
        <div className="sp-source">
          {!demo && <span>Public submissions</span>}
          <button
            className="sp-text-button"
            onClick={() => reset(city, "all", demo ? "public" : "demo")}
          >
            {demo ? "View public reports" : "View demo reports"}
          </button>
        </div>
      )}
      {reports && (
        <div
          className="sp-metrics sp-card"
          role="group"
          aria-label="Filter reports by status"
        >
          {Object.entries({
            all: demo ? "Demo reports" : "Public reports",
            ...statusLabels,
          }).map(([key, title]) => (
            <button
              key={key}
              data-status={key}
              aria-pressed={key === filter}
              onClick={() => reset(city, key === filter ? "all" : key)}
            >
              <span>{title}</span>
              <strong>
                {key === "all"
                  ? cityReports.length
                  : cityReports.filter((r) => r.status === key).length}
              </strong>
            </button>
          ))}
        </div>
      )}
      <div className="sp-columns">
        <section className="sp-card sp-cartography">
          <div className="sp-panel-heading">
            <h2>Report map</h2>
            <span className="sp-count">Approximate locations</span>
          </div>
          <RoadMap
            city={city}
            reports={visible}
            selected={selected}
            onSelect={select}
          />
        </section>
        <section
          aria-label="Report list and details"
          className="sp-card sp-recent"
        >
          {selected ? (
            <div className="sp-detail" tabIndex={-1} ref={detail}>
              <button className="sp-text-button" onClick={() => select()}>
                <ArrowLeft size={17} />
                Recent reports
              </button>
              <div>
                <StatusBadge status={selected.status} />
                <span>#{selected.id}</span>
              </div>
              <h2>{selected.road}</h2>
              <p>
                <MapPin size={16} />
                {city}
              </p>
              <p>Updated {new Date(selected.at).toLocaleDateString()}</p>
              <p>
                {selected.lat === null
                  ? "No map location shared."
                  : "The pin shows an approximate location."}
              </p>
            </div>
          ) : (
            <>
              <div className="sp-panel-heading">
                <h2>Recent reports</h2>
                <span aria-live="polite">{reports && visible.length}</span>
              </div>
              {cityReports.length > 0 && (
                <label className="sp-search">
                  <Search size={18} />
                  <input
                    aria-label="Search recent reports"
                    type="search"
                    placeholder="Search road name"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                </label>
              )}
              <div className="sp-list">
                {visible.map((item) => (
                  <button
                    key={item.id}
                    className="sp-row"
                    onClick={() => select(item)}
                  >
                    <span className="sp-number">{item.id}</span>
                    <span className="sp-row-name">
                      <strong>{item.road}</strong>
                      <small>{new Date(item.at).toLocaleDateString()}</small>
                    </span>
                    <StatusBadge status={item.status} />
                    <ChevronRight size={16} />
                  </button>
                ))}
                {!visible.length && (
                  <div className="sp-empty" role="status">
                    {error ? (
                      <>
                        <p>Reports could not be loaded.</p>
                        <button onClick={refresh} className="sp-text-button">
                          Try again
                        </button>
                      </>
                    ) : !reports ? (
                      "Loading reports…"
                    ) : cityReports.length ? (
                      <>
                        <p>No matching reports.</p>
                        <button
                          className="sp-text-button"
                          onClick={() => reset(city)}
                        >
                          Clear filters
                        </button>
                      </>
                    ) : (
                      <>
                        <p>No public reports in {city} yet.</p>
                        <Link className="sp-primary" to="?tab=reporting">
                          Report an issue
                        </Link>
                      </>
                    )}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </>
  );
}
