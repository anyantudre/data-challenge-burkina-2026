// Typed client for the FastAPI service (docs/api-contract.md).
// In local development only, when the API is unreachable, it falls back to the
// synthetic fixtures under /public/fixtures and reports `source: "demo"`.
import type { GeoLevel, Health, Indicator, IndicatorValues, Level, UnitCard } from "./types";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/+$/, "");

const FIXTURES_ALLOWED =
  process.env.NODE_ENV === "development" || process.env.NEXT_PUBLIC_USE_FIXTURES === "1";

const TIMEOUT_MS = 4000;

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

// Once the API has been found unreachable, stop retrying it for this session.
let apiUnreachable = false;

class Unreachable extends Error {}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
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
  if (!res.ok) throw new ApiError(`${res.status} ${res.statusText} : ${url}`, res.status);
  return (await res.json()) as T;
}

async function get<T>(path: string, fixture: () => Promise<T>, signal?: AbortSignal): Promise<Result<T>> {
  if (!(apiUnreachable && FIXTURES_ALLOWED)) {
    try {
      return { data: await fetchJson<T>(`${API_URL}${path}`, signal), source: "api" };
    } catch (err) {
      if (!(err instanceof Unreachable) || !FIXTURES_ALLOWED) {
        if (err instanceof Unreachable) throw new ApiError(`API injoignable (${API_URL})`);
        throw err;
      }
      apiUnreachable = true;
    }
  }
  return { data: await fixture(), source: "demo" };
}

const fx = <T>(rel: string) => fetchJson<T>(`/fixtures/${rel}`);

/**
 * Absolute URL for a static file referenced by the API (e.g. `audio.url` = "/audio/BF6201.mp3",
 * served by the API). Demo fixtures reference files of this front, so they stay relative.
 */
export function mediaUrl(url: string, source: Source): string {
  if (/^https?:\/\//i.test(url) || source === "demo") return url;
  return `${API_URL}${url.startsWith("/") ? "" : "/"}${url}`;
}

let unitsFixture: Promise<Record<string, UnitCard>> | null = null;

export const api = {
  health: (signal?: AbortSignal) => get<Health>("/health", () => fx("health.json"), signal),

  indicators: (signal?: AbortSignal) =>
    get<Indicator[]>("/indicators", () => fx("indicators.json"), signal),

  geo: (level: Level, signal?: AbortSignal) =>
    get<GeoLevel>(`/geo/${level}`, () => fx(`geo/${level}.json`), signal),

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
};
