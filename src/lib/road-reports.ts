import { useEffect, useState } from "react";
import { statusLabels } from "./reports";

export const complaintUrl = "https://pgportal.gov.in/";
export const cities = ["Delhi", "Mumbai", "Bengaluru", "Chennai"] as const;
export type City = (typeof cities)[number];
export const centers: Record<City, [number, number]> = {
  Delhi: [28.63, 77.22],
  Mumbai: [19.08, 72.88],
  Bengaluru: [12.975, 77.596],
  Chennai: [13.07, 80.26],
};
export type PublicReport = {
  id: number;
  city: City;
  road: string;
  status: keyof typeof statusLabels;
  lat: number | null;
  lng: number | null;
  at: string;
};

export function useReports(provided?: PublicReport[]) {
  const [reports, setReports] = useState<PublicReport[]>();
  const [error, setError] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (provided) {
      setReports(undefined);
      setError(false);
      return;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10000);
    let active = true;
    setError(false);
    setReports(undefined);
    const api = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/+$/, "");
    fetch(api + "/reports/public", { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const items = await response.json();
        if (
          !Array.isArray(items) ||
          !items.every(
            (item) =>
              Number.isSafeInteger(item.id) &&
              cities.includes(item.city) &&
              typeof item.road === "string" &&
              Object.prototype.hasOwnProperty.call(statusLabels, item.status) &&
              ((item.lat === null && item.lng === null) ||
                (Number.isFinite(item.lat) && Number.isFinite(item.lng))) &&
              Number.isFinite(Date.parse(item.at)),
          )
        )
          throw new Error();
        if (active) setReports(items);
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => clearTimeout(timer));
    return () => {
      active = false;
      clearTimeout(timer);
      controller.abort();
    };
  }, [version, provided]);
  return { reports: provided ?? reports, error, refresh: () => setVersion((v) => v + 1) };
}
