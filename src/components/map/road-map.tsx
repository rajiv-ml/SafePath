import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { centers, type City, type PublicReport } from "@/lib/road-reports";
import { statusLabels } from "@/lib/reports";

interface Props {
  city: City;
  reports: PublicReport[];
  selected?: PublicReport;
  onSelect: (report: PublicReport) => void;
}

export function RoadMap({ city, reports, selected, onSelect }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map>();
  const [offline, setOffline] = useState(false);
  const callback = useRef(onSelect);
  callback.current = onSelect;

  useEffect(() => {
    const element = container.current!;
    const instance = L.map(element, { scrollWheelZoom: false, attributionControl: false });
    map.current = instance;
    L.control.attribution({ prefix: false }).addTo(instance);
    const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution:
        '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
    });
    let loaded = false;
    tiles.on("tileload", () => {
      loaded = true;
      setOffline(false);
    });
    tiles.on("load", () => setOffline(!loaded));
    tiles.addTo(instance);
    const resize = new ResizeObserver(() => instance.invalidateSize());
    resize.observe(element);
    return () => {
      resize.disconnect();
      tiles.off("tileload");
      tiles.off("load");
      instance.remove();
      map.current = undefined;
    };
  }, []);

  useEffect(() => {
    const instance = map.current!;
    const markers = L.featureGroup().addTo(instance);
    for (const item of reports) {
      if (item.lat === null || item.lng === null) continue;
      const title = item.id + ". " + item.road + ", " + statusLabels[item.status];
      const active = selected?.id === item.id;
      const marker = L.marker([item.lat, item.lng], {
        title,
        alt: title,
        zIndexOffset: active ? 500 : 0,
        icon: L.divIcon({
          className: active ? "sp-pin is-active" : "sp-pin",
          html: String(item.id),
          iconSize: [36, 36],
        }),
      });
      marker
        .on("add", () => marker.getElement()?.setAttribute("aria-label", title))
        .on("click", () => callback.current(item))
        .addTo(markers);
    }
    const bounds = markers.getBounds();
    if (selected?.lat != null && selected.lng != null)
      instance.setView([selected.lat, selected.lng], 14, { animate: false });
    else if (bounds.isValid())
      instance.fitBounds(bounds, { padding: [40, 40], maxZoom: 14, animate: false });
    else instance.setView(centers[city], 12, { animate: false });
    return () => {
      markers.remove();
    };
  }, [city, reports, selected]);

  return (
    <div className="road-map">
      <div ref={container} role="region" aria-label={"Street map of " + city} />
      {offline && <span className="map-note">Street map unavailable</span>}
    </div>
  );
}
