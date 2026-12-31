import { useEffect, useRef, useState, type CSSProperties } from "react";
import { ChevronLeft, ChevronRight, ScanLine } from "lucide-react";
import {
  Detection,
  DetectionError,
  formatConfidence,
  preparePhoto,
  predict,
} from "@/lib/pothole-detection";
import { DetectionOverlay } from "./detection-overlay";

export function HomeDetection() {
  const photo = {
    src: "road-hero.png",
    alt: "Water-filled potholes on a tree-lined city road after rain",
    width: 2016,
    height: 780,
  };
  const src = import.meta.env.BASE_URL + photo.src;
  const [boxes, setBoxes] = useState<Detection[]>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const active = useRef<AbortController>();
  useEffect(() => () => active.current?.abort(), []);
  async function measure() {
    if (busy) return;
    const request = new AbortController();
    active.current = request;
    const timer = window.setTimeout(() => request.abort(), 45000);
    setBusy(true);
    setError("");
    try {
      const response = await fetch(src, { signal: request.signal });
      if (!response.ok) throw new Error();
      const blob = await response.blob();
      // Use the same JPEG conversion as the detector. Geometry is in the original image's pixel space.
      const input = await preparePhoto(
        new File([blob], photo.src, { type: "image/png" }),
      );
      const results = await predict(input, request.signal);
      setBoxes(results);
    } catch (err) {
      setError(
        err instanceof DetectionError
          ? err.message
          : "Could not analyze the photo. Try again later.",
      );
    } finally {
      window.clearTimeout(timer);
      setBusy(false);
    }
  }
  const [index, setIndex] = useState(0);
  const box = boxes?.[index];
  return (
    <figure className="cn-photo">
      <div className="cn-image">
        <div
          className="cn-frame"
          style={{
            aspectRatio: photo.width + " / " + photo.height,
            "--box-left": box?.left ?? 1,
            "--box-right": box ? box.left + box.width : 0,
          } as CSSProperties}
        >
          <img
            src={import.meta.env.BASE_URL + "road-hero-2016.webp"}
            srcSet={`${import.meta.env.BASE_URL}road-hero-1008.webp 1008w, ${import.meta.env.BASE_URL}road-hero-2016.webp 2016w`}
            sizes="(max-width: 760px) 159vw, (max-width: 1150px) 100vw, min(74vw, 1270px)"
            fetchPriority="high"
            width={photo.width}
            height={photo.height}
            alt={photo.alt}
          />
          {boxes && <DetectionOverlay boxes={boxes} />}
        </div>
      </div>
      <figcaption aria-live="polite">
        {boxes ? (
          box ? (
            <div className="cn-measures">
              {boxes.length > 1 && (
                <button
                  aria-label="Previous detection"
                  onClick={() =>
                    setIndex((index + boxes.length - 1) % boxes.length)
                  }
                >
                  <ChevronLeft size={18} />
                </button>
              )}
              <span>
                <strong>
                  {index + 1} / {boxes.length}
                </strong>{" "}
                &middot; {formatConfidence(box.confidence)} &middot; Box{" "}
                {Math.round(box.width * photo.width)} &times;{" "}
                {Math.round(box.height * photo.height)} px
              </span>
              {boxes.length > 1 && (
                <button
                  aria-label="Next detection"
                  onClick={() => setIndex((index + 1) % boxes.length)}
                >
                  <ChevronRight size={18} />
                </button>
              )}
            </div>
          ) : (
            "No potholes detected in this photo."
          )
        ) : (
          <>
            <button onClick={measure} disabled={busy}>
              <ScanLine size={18} aria-hidden="true" />
              {busy ? "Analyzing…" : "Analyze this photo"}
            </button>
            {error && <span>{error}</span>}
          </>
        )}
      </figcaption>
    </figure>
  );
}
