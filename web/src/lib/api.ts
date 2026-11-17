// Typed client for the FastAPI service (docs/api-contract.md).
//
// Demo fallback: only when NEXT_PUBLIC_DEMO_FALLBACK=1 (default in `next dev`), an unreachable API
// falls back to the synthetic fixtures under /public/fixtures and reports `source: "demo"`.
// Everywhere else (static export, production build) no fixture is ever read: an unreachable API,
// or a host answering 502, 503 or 504 while it starts, puts the client in a "waking" state and
// requests are retried with an exponential delay for up to 90 s. The shell shows that state
// (useApiStatus), so no made up figure is ever displayed.
import { useSyncExternalStore } from "react";
import type { GeoLevel, Health, Indicator, IndicatorValues, Level, UnitCard } from "./types";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/+$/, "");

function fixturesAllowed(): boolean {
  const flag = process.env.NEXT_PUBLIC_DEMO_FALLBACK ?? process.env.NEXT_PUBLIC_USE_FIXTURES;
  if (flag === "1") return true;
  if (flag === "0") return false;
  return process.env.NODE_ENV === "development";
}
const FIXTURES_ALLOWED = fixturesAllowed();

const TIMEOUT_MS = 4000;
/** While the host wakes up a request may be held open for a long time. */
const WAKE_ATTEMPT_MS = 20_000;
export const WAKE_BUDGET_MS = 90_000;
const WAKE_FIRST_DELAY_MS = 1000;
const WAKE_MAX_DELAY_MS = 16_000;

export type Source = "api" | "demo";
export interface Result<T> {
  data: T;
  source: Source;
}

export class ApiError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

// ---------- connection state (shared by every request) ----------

export type ApiPhase = "ok" | "waking" | "down";
export interface ApiStatus {
  phase: ApiPhase;
  /** Epoch ms of the next automatic attempt while waking. */
  nextRetryAt: number | null;
}

let status: ApiStatus = { phase: "ok", nextRetryAt: null };
const statusListeners = new Set<() => void>();
function setStatus(next: ApiStatus) {
  if (next.phase === status.phase && next.nextRetryAt === status.nextRetryAt) return;
  status = next;
  statusListeners.forEach((l) => l());
}

export function getApiStatus(): ApiStatus {
  return status;
}

export function subscribeApiStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

const OK_STATUS: ApiStatus = { phase: "ok", nextRetryAt: null };
export function useApiStatus(): ApiStatus {
  return useSyncExternalStore(subscribeApiStatus, getApiStatus, () => OK_STATUS);
}

// Once the API has been found unreachable in a fixture-enabled session, stop retrying it.
let apiUnreachable = false;

class Unreachable extends Error {}

/** Answers of a host that is starting (Render, a reverse proxy) rather than of the API itself. */
const WAKING_CODES = new Set([502, 503, 504]);

async function fetchJson<T>(url: string, signal?: AbortSignal, timeoutMs = TIMEOUT_MS): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener("abort", onAbort);
  let res: Response;
  try {
    res = await fetch(url, { signal: ctrl.signal, headers: { Accept: "application/json" } });
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new Unreachable(String(err));
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
  if (WAKING_CODES.has(res.status)) throw new Unreachable(`${res.status}`);
  if (!res.ok) throw new ApiError(`${res.status} ${res.statusText} : ${url}`, res.status);
  return (await res.json()) as T;
}

const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new DOMException("aborted", "AbortError"));
      },
      { once: true },
    );
  });

// One wake-up loop for the whole page: concurrent requests wait for the same /health probe.
let waking: Promise<boolean> | null = null;

/** Probes /health with an exponential delay; true once it answers, false after the budget. */
function waitForApi(): Promise<boolean> {
  waking ??= (async () => {
    const start = Date.now();
    let delay = WAKE_FIRST_DELAY_MS;
    try {
      while (Date.now() - start < WAKE_BUDGET_MS) {
        setStatus({ phase: "waking", nextRetryAt: Date.now() + delay });
        await sleep(delay);
        const left = WAKE_BUDGET_MS - (Date.now() - start);
        try {
          await fetchJson<Health>(`${API_URL}/health`, undefined, Math.max(1000, Math.min(WAKE_ATTEMPT_MS, left)));
          setStatus(OK_STATUS);
          return true;
        } catch {
          delay = Math.min(delay * 2, WAKE_MAX_DELAY_MS);
        }
      }
      setStatus({ phase: "down", nextRetryAt: null });
      return false;
    } finally {
      waking = null;
    }
  })();
  return waking;
}

/** Starts a new wake-up loop after "down" (button "Réessayer"). */
export function retryApi(): Promise<boolean> {
  return waitForApi();
}

async function get<T>(path: string, fixture: () => Promise<T>, signal?: AbortSignal): Promise<Result<T>> {
  if (apiUnreachable && FIXTURES_ALLOWED) return { data: await fixture(), source: "demo" };
  try {
    const data = await fetchJson<T>(`${API_URL}${path}`, signal);
    if (status.phase !== "ok") setStatus(OK_STATUS);
    return { data, source: "api" };
  } catch (err) {
    if (!(err instanceof Unreachable)) throw err;
    if (FIXTURES_ALLOWED) {
      apiUnreachable = true;
      return { data: await fixture(), source: "demo" };
    }
  }
  // Production: wait for the host to wake up, then try once more.
  if (!(await waitForApi())) throw new ApiError(`API injoignable (${API_URL})`);
  if (signal?.aborted) throw new DOMException("aborted", "AbortError");
  try {
    return { data: await fetchJson<T>(`${API_URL}${path}`, signal, WAKE_ATTEMPT_MS), source: "api" };
  } catch (err) {
    if (err instanceof Unreachable) throw new ApiError(`API injoignable (${API_URL})`);
    throw err;
  }
}

/** Never falls back: for data that has no fixture. */
const noFixture =
  <T>(path: string) =>
  () =>
    Promise.reject<T>(new ApiError(`Pas de donnée de démonstration pour ${path}`));

const fx = <T>(rel: string) => fetchJson<T>(`/fixtures/${rel}`);

/**
 * Absolute URL for a static file referenced by the API (e.g. `audio.url` =
 * "/audio/BF6201.mp3?v=3f2a9c0b1d4e", served by the API). The query is kept as is: `v` changes when
 * the file is regenerated, so the browser never replays an old recording. Demo fixtures reference
 * files of this front, so they stay relative.
 */
export function mediaUrl(url: string, source: Source): string {
  if (/^https?:\/\//i.test(url) || source === "demo") return url;
  return `${API_URL}${url.startsWith("/") ? "" : "/"}${url}`;
}

// ---------- model summary (GET /model) ----------

export interface ModelTestScores {
  n: number;
  mae: number | null;
  rmse: number | null;
  biais: number | null;
  spearman: number | null;
  rappel_top10: number | null;
  mae_pondere: number | null;
}

export interface ModelCandidate {
  model: string;
  retenu: boolean;
  mae_backtest: number | null;
  test: ModelTestScores | null;
}

export interface ModelTestPoint {
  province_pcode_old: string;
  province_nom: string;
  annee: number;
  sexe: string;
  observe: number | null;
  prevu: number | null;
}

export interface ModelSummary {
  modele_retenu: string;
  sexe: "T" | "F" | "G";
  annees_backtest: number[];
  annee_test: number | null;
  annee_prevision: number | null;
  candidats: ModelCandidate[];
  intervalle: {
    niveau: number | null;
    echelle: string | null;
    q_lo: number | null;
    q_hi: number | null;
    annees_calibration: number[] | null;
    largeur_mediane: number | null;
  };
  intervalle_test: {
    q_lo: number | null;
    q_hi: number | null;
    annees_calibration: number[] | null;
    couverture: number | null;
    largeur_mediane: number | null;
  };
  points_test: ModelTestPoint[];
}

let unitsFixture: Promise<Record<string, UnitCard>> | null = null;

export const api = {
  health: (signal?: AbortSignal) => get<Health>("/health", () => fx("health.json"), signal),

  indicators: (signal?: AbortSignal) => get<Indicator[]>("/indicators", () => fx("indicators.json"), signal),

  geo: (level: Level, signal?: AbortSignal) => get<GeoLevel>(`/geo/${level}`, () => fx(`geo/${level}.json`), signal),

  values: (id: string, level: Level, signal?: AbortSignal) =>
    get<IndicatorValues>(
      `/indicators/${encodeURIComponent(id)}/values?level=${level}`,
      () => fx(`values/${encodeURIComponent(id)}/${level}.json`),
      signal,
    ),

  unit: (pcode: string, signal?: AbortSignal) =>
    get<UnitCard>(
      `/units/${encodeURIComponent(pcode)}`,
      async () => {
        unitsFixture ??= fx<Record<string, UnitCard>>("units.json");
        const card = (await unitsFixture)[pcode];
        if (!card) throw new ApiError(`Unité inconnue : ${pcode}`, 404);
        return card;
      },
      signal,
    ),

  /** Model summary: candidates, test scores, interval. No demo version. */
  model: (signal?: AbortSignal) => get<ModelSummary>("/model", noFixture<ModelSummary>("/model"), signal),

  /** true when the API serves a Mooré audio summary for `pcode` (HEAD on the MP3). */
  hasAudio: async (pcode: string, signal?: AbortSignal): Promise<boolean> => {
    if (!/^(R13_)?BF\d{2,6}$/.test(pcode)) return false;
    try {
      const res = await fetch(`${API_URL}/audio/${pcode}.mp3`, { method: "HEAD", signal });
      return res.ok;
    } catch {
      return false;
    }
  },
};
