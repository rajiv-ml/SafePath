import { useEffect, useState, useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Camera,
  LayoutGrid,
  MapPin,
  Menu,
  Scan,
  X,
  RefreshCw,
} from "lucide-react";
import { cities, City, complaintUrl, useReports } from "@/lib/road-reports";
import { demoReports } from "@/lib/demo-reports";
import { statusLabels } from "@/lib/reports";
import { RoadMap } from "@/components/map/deferred-road-map";
import { StatusBadge } from "@/components/map/interactive-map";
import { HomeDetection } from "@/components/home-detection";
import "./home.css";

function Wordmark() {
  return (
    <a className="cn-brand" href="#top" aria-label="SafePath home">
      <img
        src={import.meta.env.BASE_URL + "safepath-160.webp"}
        width="48"
        height="48"
        alt=""
      />
      SafePath
    </a>
  );
}

function HomeHeader() {
  const [open, setOpen] = useState(false);

  return (
    <header
      className="cn-header"
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          setOpen(false);
          e.currentTarget.querySelector("button")?.focus();
        }
      }}
    >
      <div className="cn-wrap cn-nav">
        <Wordmark />
        <button
          className="cn-menu"
          type="button"
          aria-expanded={open}
          aria-controls="home-navigation"
          onClick={() => setOpen(!open)}
        >
          {open ? <X /> : <Menu />} Menu
        </button>
        <nav
          id="home-navigation"
          aria-label="Main"
          data-open={open}
          onClick={() => setOpen(false)}
        >
          <a href="#top" aria-current="page">
            Home
          </a>
          <a href="#reports">Road reports</a>
          <a href="#how-it-works">How it works</a>
          <a href="#complaints">Complaints</a>
          <Link to="/account">My reports</Link>
        </nav>
        <Link to="/dashboard" className="cn-action">
          <LayoutGrid size={21} aria-hidden="true" /> Dashboard
        </Link>
      </div>
    </header>
  );
}

function RoadOverview() {
  const [city, setCity] = useState<City>("Bengaluru");
  const [params, setParams] = useSearchParams();
  const demo = params.get("source") !== "public";
  const dashboard =
    "/dashboard?source=" + (demo ? "demo" : "public") + "&city=" + city;
  const { reports, error, refresh } = useReports(
    demo ? demoReports : undefined,
  );
  const navigate = useNavigate();
  const current = useMemo(
    () => reports?.filter((r) => r.city === city) ?? [],
    [reports, city],
  );
  const counts = cities.map(
    (name) => reports?.filter((r) => r.city === name).length ?? 0,
  );
  const max = Math.max(1, ...counts);
  const totals = Object.entries(statusLabels).map(([key, label]) => ({
    key,
    label,
    count: current.filter((r) => r.status === key).length,
  }));
  let start = 0;
  const segments = totals.map(({ key, count }) => {
    const end = start + (count * 100) / (current.length || 1);
    const segment = "var(--" + key + ") " + start + "% " + end + "%";
    start = end;
    return segment;
  });
  return (
    <section
      className="cn-wrap cn-reports"
      id="reports"
      aria-labelledby="report-heading"
    >
      <div className="cn-report-heading">
        <h2 id="report-heading">Road health overview</h2>
        <div className="city-bar" role="group" aria-label="City">
          {cities.map((name) => (
            <button
              key={name}
              aria-pressed={city === name}
              onClick={() => setCity(name)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className="sp-source">
        {!demo && <span>Public submissions</span>}
        <button
          className="sp-text-button"
          onClick={() => {
            const next = new URLSearchParams(params);
            next.set("source", demo ? "public" : "demo");
            setParams(next, { replace: true });
          }}
        >
          {demo ? "View public reports" : "View demo reports"}
        </button>
      </div>
      <div className="cn-preview">
        <section>
          <h3>
            <Link to={dashboard}>
              Reported potholes <ArrowUpRight />
            </Link>
          </h3>
          <RoadMap
            city={city}
            reports={current}
            onSelect={(item) => navigate(dashboard + "&report=" + item.id)}
          />
        </section>
        <section>
          <h3>Recent reports</h3>
          {current.slice(0, 3).map((item) => (
            <Link
              key={item.id}
              className="cn-recent"
              to={dashboard + "&report=" + item.id}
            >
              <MapPin aria-hidden="true" />
              <div>
                <strong>{item.road}</strong>
                <small>
                  {city} · {new Date(item.at).toLocaleDateString()}
                </small>
              </div>
              <StatusBadge status={item.status} />
            </Link>
          ))}
          {!current.length && (
            <div role="status" className="cn-empty">
              {error ? (
                <>
                  <p>Public reports are unavailable.</p>
                  <button className="sp-text-button" onClick={refresh}>
                    <RefreshCw size={16} />
                    Try again
                  </button>
                </>
              ) : !reports ? (
                "Loading reports…"
              ) : (
                <>
                  <p>No public reports in {city} yet.</p>
                  <Link to="/dashboard?tab=reporting" className="cn-link">
                    Report a road issue <ArrowUpRight size={18} />
                  </Link>
                </>
              )}
            </div>
          )}
          <Link className="cn-link" to={dashboard}>
            View all reports <ArrowUpRight size={18} />
          </Link>
        </section>
      </div>
      {reports && (
        <div className="cn-report-body">
          <section className="cn-summary">
            <h3>Report status in {city}</h3>
            <div
              className="cn-ring"
              style={{
                background: current.length
                  ? "conic-gradient(" + segments.join(",") + ")"
                  : "var(--line)",
              }}
            >
              <div>
                <strong>{current.length}</strong>
                {current.length === 1 ? "report" : "reports"}
              </div>
            </div>
            <dl>
              {totals.map(({ key, label, count }) => (
                <div key={key}>
                  <dt>
                    <span style={{ background: "var(--" + key + ")" }} />
                    {label}
                  </dt>
                  <dd>{count}</dd>
                  <dd>
                    {current.length
                      ? Math.round((100 * count) / current.length) + "%"
                      : "—"}
                  </dd>
                </div>
              ))}
            </dl>
          </section>
          <section className="cn-chart">
            <h3>Reports by city</h3>
            {cities.map((name, i) => (
              <button
                key={name}
                aria-pressed={city === name}
                onClick={() => setCity(name)}
              >
                {name}
                <span className="cn-track">
                  <span style={{ width: (counts[i] / max) * 100 + "%" }} />
                </span>
                <strong>{counts[i]}</strong>
              </button>
            ))}
          </section>
        </div>
      )}
    </section>
  );
}

export default function Home() {
  useEffect(() => {
    const previousTitle = document.title;
    document.title = "SafePath | Pothole detection and road reports";
    return () => {
      document.title = previousTitle;
    };
  }, []);

  return (
    <div className="cn-home" id="top">
      <HomeHeader />
      <main>
        <section className="cn-wrap cn-hero" aria-labelledby="hero-heading">
          <div className="cn-hero-copy">
            <h1 id="hero-heading">
              Safer roads start
              <br />
              with <em>one photo.</em>
            </h1>
            <p className="cn-intro">
              Upload a road photo to spot possible potholes. Review the results
              before filing a complaint.
            </p>
            <div className="cn-actions">
              <Link to="/pothole-detection" className="cn-action">
                <Camera size={24} aria-hidden="true" /> Upload road photo
              </Link>
              <a href="#how-it-works">
                How it works <ArrowDown size={18} aria-hidden="true" />
              </a>
            </div>
          </div>
          <HomeDetection />
        </section>
        <RoadOverview />
        <section
          className="cn-wrap cn-guide"
          id="how-it-works"
          aria-labelledby="guide-heading"
        >
          <h2 id="guide-heading">How it works</h2>
          <ol>
            <li>
              <Camera aria-hidden="true" />
              <h3>Choose a road photo</h3>
              <p>
                Use a clear photo that shows the damaged surface and the road
                around it.
              </p>
            </li>
            <li>
              <Scan aria-hidden="true" />
              <h3>Check for potholes</h3>
              <p>
                Upload the photo to the{" "}
                <Link to="/pothole-detection">pothole detector</Link>. Review
                the highlighted areas and check for anything the AI missed.
              </p>
            </li>
            <li>
              <MapPin aria-hidden="true" />
              <h3>Record the location</h3>
              <p>
                Note the street name, a nearby landmark, and the date. Keep
                these details with your photo for the complaint.
              </p>
            </li>
          </ol>
        </section>
        <section
          className="cn-wrap cn-complaints"
          id="complaints"
          aria-labelledby="complaint-heading"
        >
          <div>
            <h2 id="complaint-heading">Report a road issue</h2>
            <p>
              Get a SafePath receipt and track your report.
              <br />
              For a government grievance, use{" "}
              <a
                className="underline"
                href={complaintUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                CPGRAMS
              </a>{" "}
              separately.
            </p>
          </div>
          <Link className="cn-action" to="/dashboard?tab=reporting">
            Report or track <ArrowUpRight aria-hidden="true" />
          </Link>
        </section>
      </main>
      <footer className="cn-wrap cn-footer">
        <Wordmark />
        <a className="cn-link" href="#top">
          Back to top <ArrowUp aria-hidden="true" size={18} />
        </a>
      </footer>
    </div>
  );
}
