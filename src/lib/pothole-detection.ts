import { qualityTips } from "./photo-quality";

export interface Dimensions {
  width: number;
  height: number;
}

// All box coordinates use the visible image as a unit square.
export interface Box extends Dimensions {
  left: number;
  top: number;
}

export interface Detection extends Box {
  confidence: number;
}

export const reviewFloor = 45;
export const higherConfidence = 0.65;

export function formatConfidence(score: number) {
  if (score < 1 && score >= 0.9995) return ">99.9% confidence";
  return (score * 100).toFixed(1) + "% confidence";
}

export const roadPhotos = [
  {
    src: "road-puddle.png",
    alt: "A water-filled pothole near the edge of a road",
    width: 400,
    height: 267,
  },
  {
    src: "road-junction.png",
    alt: "Several potholes in a busy intersection after rain",
    width: 400,
    height: 224,
  },
];

export const acceptedImages = ["image/jpeg", "image/png", "image/webp"];
export const maxMegabytes = 10;

export class DetectionError extends Error {}

function invalid(): never {
  throw new DetectionError("The detector returned an unexpected result. Please try again.");
}

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function finite(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? value : invalid();
}

export function parseDetections(data: unknown, submitted: Dimensions): Detection[] {
  if (!record(data) || !Array.isArray(data.predictions) || data.error) invalid();
  const image = data.image === undefined ? submitted : data.image;
  if (!record(image)) invalid();
  const width = finite(image.width);
  const height = finite(image.height);
  if (width <= 0 || height <= 0) invalid();

  return data.predictions.map((prediction: unknown) => {
    if (
      !record(prediction) ||
      typeof prediction.class !== "string" ||
      !/^pot[ _-]?holes?$/i.test(prediction.class.trim())
    )
      invalid();
    const x = finite(prediction.x);
    const y = finite(prediction.y);
    const w = finite(prediction.width);
    const h = finite(prediction.height);
    const confidence = finite(prediction.confidence);
    if (w <= 0 || h <= 0 || confidence < 0 || confidence > 1) invalid();

    // Roboflow supplies the center, while the overlay starts at the top left.
    const left = Math.max(0, (x - w / 2) / width);
    const top = Math.max(0, (y - h / 2) / height);
    const right = Math.min(1, (x + w / 2) / width);
    const bottom = Math.min(1, (y + h / 2) / height);
    if (right <= left || bottom <= top) invalid();
    return { left, top, width: right - left, height: bottom - top, confidence };
  });
}

export interface RoadPhoto extends Dimensions {
  tips?: string[];
  name: string;
  blob: Blob;
}

// Draw once to bake in camera orientation. The preview and upload use the same bytes.
export async function preparePhoto(file: File, { checkQuality = false } = {}): Promise<RoadPhoto> {
  if (!acceptedImages.includes(file.type)) {
    throw new DetectionError("Choose a JPG, PNG or WebP photo.");
  }
  if (file.size > maxMegabytes * 1024 * 1024) {
    throw new DetectionError(`Choose a photo no larger than ${maxMegabytes} MB.`);
  }
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  try {
    const scale = Math.min(1, 2560 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const { width, height } = canvas;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Image decoding unavailable");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (value) => (value ? resolve(value) : reject(new Error("Encoding failed"))),
        "image/jpeg",
        0.94,
      );
    });
    const photo: RoadPhoto = { name: file.name, blob, width, height };
    if (checkQuality) {
      try {
        photo.tips = qualityTips(canvas);
      } catch {
        // Browser pixel readback restrictions must not prevent analysis.
      }
    }
    return photo;
  } finally {
    bitmap.close();
  }
}

export async function predict(photo: RoadPhoto, signal: AbortSignal) {
  const api = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/+$/, "");
  const body = new FormData();
  const id = crypto.getRandomValues(new Uint32Array(3)).join("-");
  body.append("file", photo.blob, `road-${id}.jpg`);
  const response = await fetch(api + "/predict/", { method: "POST", body, signal });
  if (response.status === 503)
    throw new DetectionError(
      "Detection is unavailable. Check the server’s Roboflow configuration.",
    );
  if (response.status === 413)
    throw new DetectionError("The service needs a smaller image. Try another photo.");
  if ([415, 422].includes(response.status))
    throw new DetectionError("The service could not read this photo. Try another image.");
  if (response.status === 429)
    throw new DetectionError("The detector is busy. Wait a moment and try again.");
  if (!response.ok)
    throw new DetectionError("The detection service is unavailable. Please try again later.");
  const data: unknown = await response.json().catch(invalid);
  return parseDetections(data, photo);
}
