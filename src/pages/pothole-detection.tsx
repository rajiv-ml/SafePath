import { useContext, useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ReportTransfer } from "@/lib/reports";
import {
  ArrowUpRight,
  Camera,
  Check,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CloudUpload,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Info,
  LayoutDashboard,
  LoaderCircle,
  ScanLine,
  Sun,
  X,
} from "lucide-react";
import {
  acceptedImages,
  reviewFloor,
  higherConfidence,
  Detection,
  DetectionError,
  formatConfidence,
  roadPhotos,
  maxMegabytes,
  predict,
  preparePhoto,
  RoadPhoto,
} from "@/lib/pothole-detection";
import { DetectionOverlay } from "@/components/detection-overlay";
import "./dashboard.css";
import "./pothole-detection.css";

type PhotoState =
  | { stage: "empty"; error?: string }
  | { stage: "decoding" }
  | { stage: "ready" | "analyzing"; photo: RoadPhoto; error?: string }
  | { stage: "results"; photo: RoadPhoto; boxes: Detection[] };

function PhotoPreview({
  photo,
  detections,
}: {
  photo?: RoadPhoto;
  detections: Detection[];
}) {
  const [index, setIndex] = useState(0);
  const example = roadPhotos[index];
  const boxes = detections;
  const [showBoxes, setShowBoxes] = useState(true);
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!photo) return;
    const src = URL.createObjectURL(photo.blob);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [photo]);

  const src = photo ? url : import.meta.env.BASE_URL + example.src;
  const ratio = photo
    ? photo.width / photo.height
    : example.width / example.height;
  return (
    <section className="sp-card pd-preview" aria-label="Photo preview">
      <div className="pd-heading">
        <h2>{photo ? "Your photo" : "Road photos"}</h2>
        {boxes.length > 0 && (
          <button
            type="button"
            className="sp-text-button"
            onClick={() => setShowBoxes(!showBoxes)}
          >
            {showBoxes ? <EyeOff size={17} /> : <Eye size={17} />}
            {showBoxes ? "Hide boxes" : "Show boxes"}
          </button>
        )}
      </div>
      <div className="pd-stage">
        <div
          className="pd-image"
          style={{
            aspectRatio: ratio,
            width: `min(100%, calc(var(--photo-height) * ${ratio}))`,
          }}
        >
          {src && (
            <img src={src} alt={photo ? "Selected road photo" : example.alt} />
          )}
          {showBoxes && <DetectionOverlay boxes={boxes} />}
        </div>
      </div>
      <div className="pd-caption">
        {photo ? (
          <>
            <ImageIcon size={16} aria-hidden="true" />
            <span>{photo.name}</span>
            <span>
              {photo.width} × {photo.height} px
            </span>
          </>
        ) : (
          <>
            <Info size={16} aria-hidden="true" />
            <span>Road photo · Select your own photo for analysis.</span>
            <div className="pd-pager">
              <button
                type="button"
                aria-label="Previous photo"
                onClick={() =>
                  setIndex((index + roadPhotos.length - 1) % roadPhotos.length)
                }
              >
                <ChevronLeft size={19} />
              </button>
              <span aria-live="polite">
                {index + 1} / {roadPhotos.length}
              </span>
              <button
                type="button"
                aria-label="Next photo"
                onClick={() => setIndex((index + 1) % roadPhotos.length)}
              >
                <ChevronRight size={19} />
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}

function Findings({ boxes, photo }: { boxes: Detection[]; photo: RoadPhoto }) {
  return (
    <div className="pd-findings">
      <h2>
        {boxes.length
          ? `${boxes.length} possible ${boxes.length === 1 ? "pothole" : "potholes"}`
          : "No potholes detected"}
      </h2>
      {boxes.length > 0 && (
        <ol aria-label="Possible pothole locations">
          {boxes.map((box, i) => (
            <li key={i} data-review={box.confidence < higherConfidence}>
              <span>{i + 1}</span>
              <div>
                Possible pothole {i + 1}
                <small>
                  Box {Math.round(box.width * photo.width)} ×{" "}
                  {Math.round(box.height * photo.height)} px
                </small>
              </div>
              <strong>{formatConfidence(box.confidence)}</strong>
            </li>
          ))}
        </ol>
      )}
      <p>
        {boxes.length
          ? "The numbers match the boxes on your photo. Review each area before reporting it."
          : "The model may miss damage. Check the photo yourself or try another angle."}
      </p>
    </div>
  );
}

export default function PotholeDetection({
  analyzePhoto = predict,
}: { analyzePhoto?: typeof predict } = {}) {
  const [state, setState] = useState<PhotoState>({ stage: "empty" });
  const transfer = useContext(ReportTransfer);
  const navigate = useNavigate();
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const camera = useRef<HTMLInputElement>(null);
  const active = useRef<AbortController>();
  const photo = "photo" in state ? state.photo : undefined;
  const busy = state.stage === "analyzing";
  const finished = state.stage === "results";
  const [threshold, setThreshold] = useState(reviewFloor);
  const visible = finished
    ? state.boxes.filter((box) => box.confidence >= threshold / 100)
    : [];
  const error = "error" in state ? state.error : undefined;

  useEffect(() => {
    const title = document.title;
    document.title = "Pothole detector | SafePath";
    window.scrollTo(0, 0);
    return () => {
      document.title = title;
      active.current?.abort();
    };
  }, []);

  function begin() {
    active.current?.abort();
    active.current = new AbortController();
    return active.current;
  }

  async function choose(file?: File) {
    const { signal } = begin();
    if (!file) {
      setState({ stage: "empty" });
      return;
    }
    setThreshold(reviewFloor);
    setState({ stage: "decoding" });
    try {
      const prepared = await preparePhoto(file, { checkQuality: true });
      if (!signal.aborted) setState({ stage: "ready", photo: prepared });
    } catch (err) {
      if (!signal.aborted)
        setState({
          stage: "empty",
          error:
            err instanceof DetectionError
              ? err.message
              : "This photo could not be opened. Please choose another.",
        });
    }
  }

  async function analyze() {
    if (state.stage !== "ready") return;
    const { photo } = state;
    const request = begin();
    const { signal } = request;
    setState({ stage: "analyzing", photo });
    const timer = window.setTimeout(() => {
      request.abort();
      setState({
        stage: "ready",
        photo,
        error: "The detector took too long to respond. Please try again.",
      });
    }, 45000);
    signal.addEventListener("abort", () => window.clearTimeout(timer), {
      once: true,
    });
    try {
      const boxes = await analyzePhoto(photo, signal);
      if (!signal.aborted) setState({ stage: "results", photo, boxes });
    } catch (err) {
      if (!signal.aborted)
        setState({
          stage: "ready",
          photo,
          error:
            err instanceof DetectionError
              ? err.message
              : "Could not reach the detector. Check your connection and try again.",
        });
    } finally {
      window.clearTimeout(timer);
    }
  }

  function selectFile(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (file) choose(file);
    input.value = "";
  }

  return (
    <div className="sp-dashboard pd-page">
      <header className="sp-header">
        <div className="sp-width">
          <Link className="sp-logo" to="/" aria-label="SafePath home">
            <img
              src={import.meta.env.BASE_URL + "safepath-160.webp"}
              width="44"
              height="44"
              alt=""
            />{" "}
            SafePath
          </Link>
          <Link className="sp-primary" to="/dashboard">
            <LayoutDashboard size={18} aria-hidden="true" /> Dashboard
          </Link>
        </div>
      </header>
      <main className="sp-width">
        <div className="pd-title">
          <h1>Pothole detector</h1>
          <p>Check a road photo for signs of damage with SafePath’s AI.</p>
        </div>
        <div className="pd-workspace" data-selected={!!photo}>
          <section className="sp-card pd-controls" aria-label="Photo analysis">
            <input
              ref={picker}
              type="file"
              aria-label="Choose a road photo"
              hidden
              accept={acceptedImages.join(",")}
              onChange={(event) => selectFile(event.target)}
            />
            <input
              ref={camera}
              type="file"
              aria-label="Take a road photo"
              hidden
              capture="environment"
              accept="image/*"
              onChange={(event) => selectFile(event.target)}
            />
            {!photo && (
              <>
                <h2>Upload a photo</h2>
                <div
                  className="pd-drop"
                  data-dragging={dragging}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={(event) => {
                    if (
                      !event.currentTarget.contains(
                        event.relatedTarget as Node | null,
                      )
                    )
                      setDragging(false);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDragging(false);
                    if (event.dataTransfer.files.length !== 1) {
                      begin();
                      setState({
                        stage: "empty",
                        error: "Choose one photo at a time.",
                      });
                      return;
                    }
                    choose(event.dataTransfer.files[0]);
                  }}
                >
                  <span className="pd-icon">
                    <CloudUpload aria-hidden="true" size={32} />
                  </span>
                  <strong>
                    {dragging ? "Drop to preview" : "Drop a road photo here"}
                  </strong>
                  <span>JPG, PNG or WebP · Up to {maxMegabytes} MB</span>
                  <div className="pd-choices">
                    <button
                      type="button"
                      className="sp-primary"
                      onClick={() => picker.current?.click()}
                    >
                      <ImageIcon size={18} aria-hidden="true" /> Choose photo
                    </button>
                    <button
                      type="button"
                      className="pd-secondary"
                      onClick={() => camera.current?.click()}
                    >
                      <Camera size={19} aria-hidden="true" /> Take a photo
                    </button>
                  </div>
                </div>
                <section className="pd-tips" aria-label="Photo tips">
                  <h2>
                    <Sun aria-hidden="true" size={22} /> Photo tips
                  </h2>
                  <ul>
                    {[
                      "Use even daylight",
                      "Keep the camera steady",
                      "Include the surrounding road",
                    ].map((tip) => (
                      <li key={tip}>
                        <Check size={16} aria-hidden="true" />
                        {tip}
                      </li>
                    ))}
                  </ul>
                </section>
              </>
            )}
            <div role="status">
              {state.stage === "decoding" && (
                <p className="pd-working">Preparing your photo…</p>
              )}
              {finished &&
                (state.boxes.length && !visible.length ? (
                  <h2>
                    No detections at this threshold. Lower the minimum
                    confidence to see more.
                  </h2>
                ) : (
                  <Findings boxes={visible} photo={state.photo} />
                ))}
              {photo && !finished && (
                <>
                  <h2>{busy ? "Checking your photo…" : "Ready to check"}</h2>
                  {!busy && !!photo.tips?.length && (
                    <ul className="pd-quality">
                      {photo.tips.map((tip) => (
                        <li key={tip}>{tip}</li>
                      ))}
                    </ul>
                  )}
                  <p className="pd-description">
                    {busy
                      ? "You can cancel or replace this photo at any time."
                      : photo.tips?.length
                        ? "You can still analyze this photo or choose a clearer one."
                        : "Make sure the damaged area is clearly visible in the preview."}
                  </p>
                </>
              )}
            </div>
            {finished && state.boxes.length > 0 && (
              <div className="pd-sensitivity">
                <label htmlFor="pd-cutoff">
                  Minimum confidence <strong>{threshold}%</strong>
                </label>
                <input
                  id="pd-cutoff"
                  type="range"
                  min={reviewFloor}
                  max={100}
                  step={1}
                  value={threshold}
                  aria-valuetext={threshold + "%"}
                  onChange={(e) => setThreshold(e.currentTarget.valueAsNumber)}
                />
                <small>
                  Lower for more detections. Amber marks scores below 65%. Lime
                  marks 65% and above.
                </small>
              </div>
            )}
            {error && (
              <p className="pd-error" role="alert">
                <CircleAlert size={18} aria-hidden="true" />
                {error}
              </p>
            )}
            {photo && (
              <>
                {!finished && (
                  <button
                    className="sp-primary pd-submit"
                    onClick={analyze}
                    disabled={busy}
                  >
                    {busy ? (
                      <>
                        <LoaderCircle className="animate-spin" size={20} />{" "}
                        Analyzing…
                      </>
                    ) : (
                      <>
                        <ScanLine size={20} aria-hidden="true" />{" "}
                        {error ? "Try again" : "Detect potholes"}
                      </>
                    )}
                  </button>
                )}
                {busy && (
                  <button
                    className="pd-secondary"
                    onClick={() => {
                      active.current?.abort();
                      setState({ stage: "ready", photo });
                    }}
                  >
                    Cancel analysis
                  </button>
                )}
                {!busy && (
                  <button
                    type="button"
                    className={
                      finished
                        ? "sp-primary pd-submit"
                        : "sp-text-button pd-submit"
                    }
                    onClick={() => {
                      if (transfer)
                        transfer.current = {
                          photo,
                          count: finished ? visible.length : undefined,
                        };
                      navigate("/dashboard?tab=reporting");
                    }}
                  >
                    Report with this photo{" "}
                    <ArrowUpRight size={18} aria-hidden="true" />
                  </button>
                )}
                <div className="pd-replace">
                  <button
                    className="pd-secondary"
                    onClick={() => picker.current?.click()}
                  >
                    <ImageIcon size={18} aria-hidden="true" />
                    Change photo
                  </button>
                  <button
                    className="pd-secondary"
                    aria-label="Remove photo"
                    title="Remove photo"
                    onClick={() => choose()}
                  >
                    <X size={20} />
                  </button>
                </div>
              </>
            )}
            {!finished && (
              <p className="pd-disclosure">
                <Info size={17} aria-hidden="true" />
                When you select Detect potholes, SafePath sends the photo to
                Roboflow for analysis. Filing a complaint is a separate step.
              </p>
            )}
          </section>
          {state.stage === "decoding" ? (
            <div className="sp-card pd-loading">
              <LoaderCircle className="animate-spin" aria-hidden="true" />
            </div>
          ) : (
            <PhotoPreview
              key={photo ? "upload" : "example"}
              photo={photo}
              detections={visible}
            />
          )}
        </div>
      </main>
    </div>
  );
}
