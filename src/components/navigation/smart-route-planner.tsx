import { useState } from "react";
import { ArrowUpRight, Route } from "lucide-react";
import { Link } from "react-router-dom";

export function SmartRoutePlanner() {
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  return (
    <div className="sp-columns">
      <form
        className="sp-card sp-pad"
        action="https://www.google.com/maps/dir/"
        method="get"
        target="_blank"
        rel="noopener noreferrer"
      >
        <h2>Get directions</h2>
        <input type="hidden" name="api" value="1" />
        <label className="sp-field">
          Starting point
          <input
            name="origin"
            required
            value={start}
            onChange={(e) => setStart(e.target.value)}
            placeholder="Street, landmark or city"
          />
        </label>
        <label className="sp-field">
          Destination
          <input
            name="destination"
            required
            value={end}
            onChange={(e) => setEnd(e.target.value)}
            placeholder="Where are you going?"
          />
        </label>
        <p className="rp-disclosure">
          Opening directions shares these locations with Google Maps in a new tab.
        </p>
        <button className="sp-primary" disabled={!start.trim() || !end.trim()}>
          Open Google Maps <ArrowUpRight size={18} />
        </button>
      </form>
      <section className="sp-card sp-pad sp-route-note">
        <Route size={34} />
        <h2>Check road reports</h2>
        <p>
          Review nearby issues before leaving. SafePath reports do not affect the directions Google
          Maps gives you.
        </p>
        <Link to="/dashboard" className="sp-text-button">
          View report map <ArrowUpRight size={18} />
        </Link>
      </section>
    </div>
  );
}
