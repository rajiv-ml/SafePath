import { createContext, type MutableRefObject } from "react";
import type { RoadPhoto } from "./pothole-detection";

export interface ReportSeed {
  photo: RoadPhoto;
  count?: number;
}

// Pass the detector's photo within this React tree, outside browser history and storage.
export const ReportTransfer = createContext<MutableRefObject<ReportSeed | null> | null>(null);

export const statusLabels = {
  submitted: "Submitted",
  reviewing: "Under review",
  resolved: "Resolved",
  closed: "Closed without repair",
};

export type Receipt = {
  receipt: string;
  events: { status: keyof typeof statusLabels; at: string }[];
};

const api = (import.meta.env.VITE_API_URL || "http://localhost:8000").replace(/\/+$/, "");
export const receiptPattern = /^SP-[A-Za-z0-9_-]{22}$/;
const lastReceipt = "safepath.lastReceipt";

export function savedReceipt() {
  try {
    const code = sessionStorage.getItem(lastReceipt) || "";
    return receiptPattern.test(code) ? code : "";
  } catch {
    return "";
  }
}

export function rememberReceipt(code: string) {
  try {
    if (code) sessionStorage.setItem(lastReceipt, code);
    else sessionStorage.removeItem(lastReceipt);
  } catch {
    // Receipt lookup also works by pasting a code when storage is unavailable.
  }
}

export class ReportError extends Error {}

async function request(body: FormData | string): Promise<Receipt> {
  const tracking = typeof body === "string";
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), 30000);
  try {
    const response = await fetch(api + (tracking ? "/reports/status" : "/reports"), {
      method: "POST",
      credentials: tracking ? "omit" : "include",
      body: tracking ? JSON.stringify({ receipt: body }) : body,
      headers: tracking ? { "Content-Type": "application/json" } : undefined,
      signal: controller.signal,
    });
    if (tracking && [404, 422].includes(response.status))
      throw new ReportError("Receipt not found. Check the code and try again.");
    if (response.status === 429) throw new ReportError("The service is busy. Try again shortly.");
    if (response.status === 413)
      throw new ReportError("Choose a smaller photo or remove the attachment.");
    if (response.status === 422 || response.status === 415)
      throw new ReportError("Check the location, description and attached photo.");
    if (!response.ok) throw new Error();
    const result = await response.json();
    if (
      typeof result?.receipt !== "string" ||
      !receiptPattern.test(result.receipt) ||
      (tracking && result.receipt !== body) ||
      !Array.isArray(result.events) ||
      !result.events.length ||
      !result.events.every(
        (entry: Receipt["events"][number]) =>
          typeof entry?.status === "string" &&
          Object.hasOwnProperty.call(statusLabels, entry.status) &&
          typeof entry.at === "string" &&
          Number.isFinite(Date.parse(entry.at)),
      )
    )
      throw new Error();
    return result;
  } catch (error) {
    if (error instanceof ReportError) throw error;
    throw new ReportError(
      tracking
        ? "Could not check this report. Try again shortly."
        : "Submission couldn’t be confirmed. Retry without changing the form to avoid a duplicate.",
    );
  } finally {
    window.clearTimeout(timer);
  }
}

export function checkStatus(code: string) {
  return request(code);
}

export function sendReport(form: FormData) {
  return request(form);
}
