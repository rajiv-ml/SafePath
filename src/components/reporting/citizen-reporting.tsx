import { useContext, useEffect, useRef, useState, type FormEvent } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  Camera,
  Check,
  ImagePlus,
  Landmark,
  LocateFixed,
  X,
} from "lucide-react";
import { complaintUrl, cities } from "@/lib/road-reports";
import {
  acceptedImages,
  DetectionError,
  preparePhoto,
  type RoadPhoto,
} from "@/lib/pothole-detection";
import {
  Receipt,
  rememberReceipt,
  ReportTransfer,
  savedReceipt,
  sendReport,
  ReportError,
} from "@/lib/reports";
import { CopyButton, ReportTracker } from "./report-tracker";
import { NearbyReports } from "./nearby-reports";
import "./reporting.css";

function Attachment({
  photo,
  change,
  pending,
  setPending,
}: {
  photo?: RoadPhoto;
  change: (value?: RoadPhoto) => void;
  pending: boolean;
  setPending: (value: boolean) => void;
}) {
  const [url, setUrl] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    if (!photo) return;
    const src = URL.createObjectURL(photo.blob);
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [photo]);

  async function pick(input: HTMLInputElement) {
    const file = input.files?.[0];
    if (!file) return;
    input.value = "";
    setPending(true);
    setError("");
    try {
      change(await preparePhoto(file));
    } catch (err) {
      setError(err instanceof DetectionError ? err.message : "Choose a readable road photo.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="rp-attachment">
      <strong>
        Road photo <span>(optional)</span>
      </strong>
      {photo ? (
        <div className="rp-preview">
          <img src={url || undefined} alt="Attached road damage" />
          <span>{photo.name}</span>
          <button
            type="button"
            aria-label="Remove photo"
            onClick={() => {
              setUrl("");
              change();
            }}
          >
            <X size={20} />
          </button>
        </div>
      ) : (
        <div className="sp-photo">
          {pending ? (
            <p role="status">Preparing photo…</p>
          ) : (
            <>
              <div>
                <label>
                  <ImagePlus size={18} /> Choose photo
                  <input
                    type="file"
                    accept={acceptedImages.join(",")}
                    className="sr-only"
                    onChange={(e) => pick(e.target)}
                  />
                </label>
                <label>
                  <Camera size={18} /> Take photo
                  <input
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="sr-only"
                    onChange={(e) => pick(e.target)}
                  />
                </label>
              </div>
              <small>JPG, PNG or WebP · Up to 10 MB</small>
            </>
          )}
          {error && <p role="alert">{error} You can also submit without a photo.</p>}
        </div>
      )}
    </div>
  );
}

export function CitizenReporting() {
  const transfer = useContext(ReportTransfer);
  const [photo, setPhoto] = useState(transfer?.current?.photo);
  const [suggestion] = useState(() => {
    const count = transfer?.current?.count;
    return count
      ? `The photo check flagged ${count} possible ${count === 1 ? "pothole" : "potholes"}.`
      : "";
  });
  const [description, setDescription] = useState(suggestion);
  const [location, setLocation] = useState("");
  const [share, setShare] = useState(false);
  const [city, setCity] = useState("");
  const [road, setRoad] = useState("");
  const [coords, setCoords] = useState<{ latitude: string; longitude: string }>();
  const [locating, setLocating] = useState(false);
  const [gpsError, setGpsError] = useState("");
  const [pending, setPending] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [receipt, setReceipt] = useState<Receipt>();
  const [code, setCode] = useState(savedReceipt);
  const requestId = useRef("");
  const heading = useRef<HTMLHeadingElement>(null);
  const summary = [
    location.trim(),
    coords && `${coords.latitude}, ${coords.longitude}`,
    description.trim(),
  ]
    .filter(Boolean)
    .join("\n\n");

  useEffect(() => {
    if (transfer) transfer.current = null;
  }, [transfer]);
  useEffect(() => {
    if (receipt) heading.current?.focus();
  }, [receipt]);

  function edited() {
    requestId.current = "";
    setError("");
  }

  function locate() {
    setGpsError("");
    const failed = () => {
      setGpsError("Location unavailable. Enter the street or landmark above.");
      setLocating(false);
    };
    if (!navigator.geolocation) return failed();
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setCoords({ latitude: coords.latitude.toFixed(5), longitude: coords.longitude.toFixed(5) });
        edited();
        setLocating(false);
      },
      failed,
      { timeout: 8000, enableHighAccuracy: true },
    );
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (sending || pending || locating) return;
    if (location.trim().length < 3 || description.trim().length < 5) {
      setError("Enter a location of at least 3 characters and a description of at least 5.");
      return;
    }
    setSending(true);
    setError("");
    try {
      requestId.current ||= crypto.randomUUID();
      const data = new FormData();
      data.set("request_id", requestId.current);
      data.set("location", location.trim());
      data.set("description", description.trim());
      if (share) {
        data.set("public_road", road.trim());
        data.set("public_city", city);
      }
      if (coords) {
        data.set("latitude", coords.latitude);
        data.set("longitude", coords.longitude);
      }
      if (photo) data.set("file", photo.blob, "road.jpg");
      const result = await sendReport(data);
      rememberReceipt(result.receipt);
      setCode(result.receipt);
      setReceipt(result);
      setPhoto(undefined);
    } catch (err) {
      setError(
        err instanceof ReportError
          ? err.message
          : "Could not start submission. Use HTTPS or localhost and try again.",
      );
    } finally {
      setSending(false);
    }
  }

  function reset() {
    edited();
    setLocation("");
    setShare(false);
    setCity("");
    setRoad("");
    setDescription("");
    setCoords(undefined);
    setGpsError("");
    setReceipt(undefined);
    window.requestAnimationFrame(() => document.getElementById("road-location")?.focus());
  }

  return (
    <div className="sp-columns sp-reporting">
      {receipt ? (
        <section className="sp-card sp-pad rp-success">
          <span>
            <Check size={30} />
          </span>
          <h2 ref={heading} tabIndex={-1}>
            Report saved to SafePath
          </h2>
          <p>Submitted on {new Date(receipt.events[0].at).toLocaleString()}</p>
          <div className="rp-code">
            <strong>Private receipt code</strong>
            <code>{receipt.receipt}</code>
            <CopyButton label="Copy code" text={receipt.receipt} />
          </div>
          <p>
            Save this code to check progress later. Anyone with it can see status updates. This tab
            remembers your latest code until you close it or select Forget code.
          </p>
          <button className="sp-primary" onClick={reset}>
            Report another issue <ArrowRight size={17} />
          </button>
        </section>
      ) : (
        <form className="sp-card sp-pad rp-form" onSubmit={submit}>
          <h2>Road details</h2>
          <p>Signed-in reports appear in My reports. Guests can track a complaint with its private receipt code.</p>
          <fieldset disabled={sending}>
            <label className="sp-field">
              Location
              <input
                id="road-location"
                value={location}
                placeholder="Street, landmark and city"
                maxLength={200}
                required
                minLength={3}
                onChange={(e) => {
                  setLocation(e.target.value);
                  edited();
                }}
              />
            </label>
            {coords ? (
              <>
                <div className="rp-coords">
                  {(["latitude", "longitude"] as const).map((key) => {
                    const max = key === "latitude" ? 90 : 180;
                    return (
                      <label className="sp-field" key={key}>
                        {key === "latitude" ? "Latitude" : "Longitude"}
                        <input
                          type="number"
                          min={-max}
                          max={max}
                          step="any"
                          required
                          value={coords[key]}
                          onChange={(e) => {
                            setCoords({ ...coords, [key]: e.target.value });
                            edited();
                          }}
                        />
                      </label>
                    );
                  })}
                </div>
                <button
                  className="sp-text-button"
                  type="button"
                  onClick={() => {
                    setCoords(undefined);
                    edited();
                  }}
                >
                  Remove coordinates
                </button>
                <NearbyReports key={coords.latitude + "," + coords.longitude} {...coords} />
              </>
            ) : (
              <button className="sp-text-button" type="button" disabled={locating} onClick={locate}>
                <LocateFixed size={17} />
                {locating ? "Finding location…" : "Use current location"}
              </button>
            )}
            {gpsError && <small role="status">{gpsError}</small>}
            <label className="sp-field">
              Description
              <textarea
                rows={3}
                required
                minLength={5}
                maxLength={1200}
                value={description}
                placeholder="Describe the damage and where it is on the road"
                onChange={(e) => {
                  setDescription(e.target.value);
                  edited();
                }}
              />
            </label>
            <Attachment
              photo={photo}
              change={(value) => {
                setPhoto(value);
                if (!value && suggestion)
                  setDescription((text) => text.replace(suggestion, "").trimStart());
                edited();
              }}
              pending={pending}
              setPending={setPending}
            />
            <label className="rp-share">
              <input
                type="checkbox"
                checked={share}
                onChange={(e) => {
                  setShare(e.target.checked);
                  edited();
                }}
              />
              Share this issue on the public dashboard
            </label>
            {share && (
              <>
                <p>
                  Anyone can see the road, city, status and update date. If you add coordinates, the
                  public map rounds them to two decimal places. Photos and private notes stay off
                  the map.
                </p>
                <label className="sp-field">
                  City
                  <select
                    required
                    value={city}
                    onChange={(e) => {
                      setCity(e.target.value);
                      edited();
                    }}
                  >
                    <option value="">Select a city</option>
                    {cities.map((name) => (
                      <option key={name}>{name}</option>
                    ))}
                  </select>
                </label>
                <label className="sp-field">
                  Public road name
                  <input
                    required
                    minLength={3}
                    maxLength={90}
                    value={road}
                    placeholder="Road name only, no personal details"
                    onChange={(e) => {
                      setRoad(e.target.value);
                      edited();
                    }}
                  />
                </label>
              </>
            )}
          </fieldset>
          <p className="rp-disclosure">
            SafePath stores these details and any attached photo for review. Government complaints
            are filed separately.
          </p>
          {error && <p role="alert">{error}</p>}
          <button className="sp-primary" disabled={pending || sending || locating}>
            {sending ? "Submitting…" : "Submit report"} <ArrowRight size={18} />
          </button>
        </form>
      )}
      <aside>
        <ReportTracker key={code} initialCode={code} />
        <section className="sp-card sp-pad rp-portal">
          <h2>
            <Landmark size={22} aria-hidden="true" /> Government complaints
          </h2>
          <p>
            For an official grievance, paste your details into CPGRAMS and attach your photo there.
          </p>
          {summary && <p className="sp-draft">{summary}</p>}
          <div>
            <CopyButton label="Copy text" text={summary} />
            <a
              className="sp-text-button"
              href={complaintUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open CPGRAMS <ArrowUpRight size={17} />
            </a>
          </div>
        </section>
      </aside>
    </div>
  );
}
