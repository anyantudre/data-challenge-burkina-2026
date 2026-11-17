import { afterEach, describe, expect, it, vi } from "vitest";

// Production behaviour of lib/api.ts: never a fixture, a "waking" state while the host starts.
describe("api.ts without demo fallback", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
    vi.resetModules();
  });

  it("retries while the host answers 503, then returns API data (source api)", async () => {
    vi.stubEnv("NEXT_PUBLIC_DEMO_FALLBACK", "0");
    vi.stubEnv("NEXT_PUBLIC_API_URL", "http://api.test");
    let calls = 0;
    const fetchMock = vi.fn(async (url: string) => {
      calls += 1;
      if (String(url).includes("/fixtures/")) throw new Error("fixture read");
      if (calls < 3) return new Response("", { status: 503 });
      return new Response(JSON.stringify({ status: "ok", version: "x" }), { status: 200 });
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.useFakeTimers();
    const mod = await import("@/lib/api");
    const phases: string[] = [];
    mod.subscribeApiStatus(() => phases.push(mod.getApiStatus().phase));
    const p = mod.api.health();
    await vi.runAllTimersAsync();
    const r = await p;
    expect(r.source).toBe("api");
    expect(phases[0]).toBe("waking");
    expect(mod.getApiStatus().phase).toBe("ok");
    expect(fetchMock.mock.calls.every(([u]) => !String(u).includes("/fixtures/"))).toBe(true);
  });

  it("gives up after the budget with an error, never demo figures", async () => {
    vi.stubEnv("NEXT_PUBLIC_DEMO_FALLBACK", "0");
    vi.stubEnv("NEXT_PUBLIC_API_URL", "http://api.test");
    const fetchMock = vi.fn(async (url: string): Promise<Response> => {
      throw new TypeError(`Failed to fetch ${url}`);
    });
    vi.stubGlobal("fetch", fetchMock);
    vi.useFakeTimers();
    const mod = await import("@/lib/api");
    const p = mod.api.values("abandon_primaire", "province");
    const done = expect(p).rejects.toThrow(/injoignable/);
    await vi.runAllTimersAsync();
    await done;
    expect(mod.getApiStatus().phase).toBe("down");
    expect(fetchMock.mock.calls.some(([u]) => String(u).includes("/fixtures/"))).toBe(false);
  });

  it("falls back to the fixtures only when NEXT_PUBLIC_DEMO_FALLBACK=1", async () => {
    vi.stubEnv("NEXT_PUBLIC_DEMO_FALLBACK", "1");
    vi.stubEnv("NEXT_PUBLIC_API_URL", "http://api.test");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        if (String(url).startsWith("http://api.test")) throw new TypeError("Failed to fetch");
        return new Response(JSON.stringify({ status: "demo", version: "x" }), { status: 200 });
      }),
    );
    const mod = await import("@/lib/api");
    const r = await mod.api.health();
    expect(r.source).toBe("demo");
  });
});
