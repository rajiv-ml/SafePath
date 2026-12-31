import { lazy, Suspense, useEffect, useRef, useState, type ComponentProps } from "react";

const MapView = lazy(() =>
  import("./road-map").then(({ RoadMap }) => ({ default: RoadMap })),
);

export function RoadMap(props: ComponentProps<typeof MapView>) {
  const placeholder = useRef<HTMLDivElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    if (!("IntersectionObserver" in window)) {
      setReady(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        observer.disconnect();
        setReady(true);
      }
    }, { rootMargin: "120px" });
    observer.observe(placeholder.current!);
    return () => observer.disconnect();
  }, []);

  const loading = <div ref={placeholder} className="road-map map-loading">Loading map…</div>;
  return ready ? <Suspense fallback={loading}><MapView {...props} /></Suspense> : loading;
}
