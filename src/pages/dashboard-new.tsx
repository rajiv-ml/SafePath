import { useEffect } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { Bell, Camera, FilePenLine, Map, Route } from "lucide-react";
import { InteractiveMap } from "@/components/map/interactive-map";
import { CitizenReporting } from "@/components/reporting/citizen-reporting";
import { SmartRoutePlanner } from "@/components/navigation/smart-route-planner";
import { MunicipalAlertSystem } from "@/components/municipal/alert-system";
import "./dashboard.css";

const views = [
  { id: "map", label: "Road map", title: "Road dashboard", icon: Map },
  { id: "reporting", label: "Report issue", title: "Report a road issue", icon: FilePenLine },
  { id: "routes", label: "Routes", title: "Plan a route", icon: Route },
  { id: "alerts", label: "Alerts", title: "Road alerts", icon: Bell },
];

export default function Dashboard() {
  const [params] = useSearchParams();
  const view = views.find((item) => item.id === params.get("tab")) ?? views[0];
  useEffect(() => {
    const previousTitle = document.title;
    document.title = view.title + " | SafePath";
    window.scrollTo(0, 0);
    return () => {
      document.title = previousTitle;
    };
  }, [view]);

  return (
    <div className="sp-dashboard">
      <header className="sp-header">
        <div className="sp-width">
          <Link className="sp-logo" to="/" aria-label="SafePath home">
            <img src={import.meta.env.BASE_URL + "safepath-160.webp"} width="44" height="44" alt="" />
            SafePath
          </Link>
          <nav aria-label="Dashboard">
            {views.map(({ id, label, icon: Icon }) => (
              <Link
                key={id}
                to={id === "map" ? "/dashboard" : "?tab=" + id}
                aria-current={view.id === id ? "page" : undefined}
              >
                <Icon size={18} aria-hidden="true" /> {label}
              </Link>
            ))}
          </nav>
          <Link className="sp-primary" to="/pothole-detection">
            <Camera size={19} aria-hidden="true" /> Detect potholes
          </Link>
        </div>
      </header>
      <main className="sp-width">
        <div className="sp-title">
          <h1>{view.title}</h1>
          <Link className="sp-text-button" to="/account">My reports</Link>
          {view.id === "reporting" && (
            <button
              className="sp-text-button sp-track-jump"
              onClick={() => document.getElementById("receipt-code")?.focus()}
            >
              Track a report
            </button>
          )}
        </div>
        {view.id === "map" && <InteractiveMap />}
        {/* Keep local photo and notes while moving between dashboard sections. */}
        <div hidden={view.id !== "reporting"}>
          <CitizenReporting />
        </div>
        {view.id === "routes" && <SmartRoutePlanner />}
        {view.id === "alerts" && <MunicipalAlertSystem />}
      </main>
    </div>
  );
}
