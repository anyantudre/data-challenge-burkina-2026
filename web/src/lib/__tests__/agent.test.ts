import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  EMPTY_TURN,
  buildMessages,
  chunkForTranslation,
  commonLevel,
  createSseParser,
  describeUi,
  fetchStatus,
  isInternalHref,
  parseBlocks,
  parseInline,
  reduceTurn,
  streamChat,
  tidyDashes,
  translateText,
} from "../agent";
import { cut, fakeFetch, setFakePace, toSse } from "../agentFake";
import type { AgentEvent, ChatRequest } from "../agentTypes";

const contract = JSON.parse(readFileSync(join(__dirname, "..", "..", "..", "..", "docs", "agent-contract-cases.json"), "utf8")) as {
  exemple_flux: { requete: ChatRequest; evenements: AgentEvent[]; erreur: AgentEvent[] };
};

const frame = (ev: Record<string, unknown>) => `event: ${ev.event}\ndata: ${JSON.stringify(ev)}\n\n`;

function collect() {
  const events: AgentEvent[] = [];
  const invalid: string[] = [];
  const parser = createSseParser(
    (e) => events.push(e),
    (r) => invalid.push(r),
  );
  return { events, invalid, parser };
}

function sseFetch(chunks: string[], init: ResponseInit = { status: 200 }) {
  return vi.fn(async () => {
    const enc = new TextEncoder();
    const body = new ReadableStream<Uint8Array>({
      start(c) {
        for (const ch of chunks) c.enqueue(enc.encode(ch));
        c.close();
      },
    });
    return new Response(body, { headers: { "Content-Type": "text/event-stream" }, ...init });
  });
}

const REQ: ChatRequest = contract.exemple_flux.requete;

describe("SSE parser", () => {
  it("rebuilds events cut at every possible point", () => {
    const text = contract.exemple_flux.evenements.map((e) => frame(e as never)).join("");
    for (const size of [1, 2, 3, 7, 64, 1000]) {
      const { events, invalid, parser } = collect();
      for (let i = 0; i < text.length; i += size) parser.push(text.slice(i, i + size));
      parser.end();
      expect(invalid).toEqual([]);
      expect(events).toEqual(contract.exemple_flux.evenements);
    }
  });

  it("ignores the ping comments, unknown fields and empty frames", () => {
    const { events, parser } = collect();
    parser.push(": ping\n\n");
    parser.push("id: 4\nretry: 100\n\n");
    parser.push(frame({ event: "delta", text: "Bonjour" }));
    parser.push(": ping\n\n");
    parser.end();
    expect(events).toEqual([{ event: "delta", text: "Bonjour" }]);
  });

  it("accepts CRLF line ends, even split between two chunks", () => {
    const { events, parser } = collect();
    const text = frame({ event: "delta", text: "a" }).replace(/\n/g, "\r\n");
    const at = text.indexOf("\r\n") + 1; // between \r and \n
    parser.push(text.slice(0, at));
    parser.push(text.slice(at));
    parser.end();
    expect(events).toEqual([{ event: "delta", text: "a" }]);
  });

  it("joins several data lines and takes the event name from the event line", () => {
    const { events, parser } = collect();
    parser.push('event: delta\ndata: {"text":\ndata: "x"}\n\n');
    parser.end();
    expect(events).toEqual([{ event: "delta", text: "x" }]);
  });

  it("reports invalid JSON, unknown events and mismatched names, and goes on", () => {
    const { events, invalid, parser } = collect();
    parser.push("event: delta\ndata: {pas du json\n\n");
    parser.push(frame({ event: "inconnu", x: 1 }));
    parser.push('event: delta\ndata: {"event":"done","reason":"end"}\n\n');
    parser.push(frame({ event: "done", reason: "end" }));
    parser.end();
    expect(invalid).toHaveLength(3);
    expect(events).toEqual([{ event: "done", reason: "end" }]);
  });

  it("flushes a last frame without its blank line at the end", () => {
    const { events, parser } = collect();
    parser.push('event: done\ndata: {"event":"done","reason":"end"}');
    parser.end();
    expect(events).toEqual([{ event: "done", reason: "end" }]);
  });
});

describe("streamChat", () => {
  it("posts the request and dispatches every event of a stream cut in uneven chunks", async () => {
    const chunks = cut(toSse(contract.exemple_flux.evenements, 2));
    const fetchImpl = sseFetch(chunks);
    const events: AgentEvent[] = [];
    const reason = await streamChat(REQ, { onEvent: (e) => events.push(e), fetchImpl, baseUrl: "http://api" });
    expect(reason).toBe("end");
    expect(events).toEqual(contract.exemple_flux.evenements);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("http://api/agent/chat");
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual(REQ);
  });

  it("passes the error stream of the contract through", async () => {
    const events: AgentEvent[] = [];
    const reason = await streamChat(REQ, { onEvent: (e) => events.push(e), fetchImpl: sseFetch(toSse(contract.exemple_flux.erreur)) });
    expect(reason).toBe("error");
    expect(events.map((e) => e.event)).toEqual(["meta", "error", "done"]);
  });

  it("turns HTTP errors into error then done events", async () => {
    const cases: [number, string][] = [
      [429, "quota"],
      [422, "invalid"],
      [404, "unavailable"],
      [502, "provider"],
    ];
    for (const [status, code] of cases) {
      const events: AgentEvent[] = [];
      const fetchImpl = vi.fn(async () => new Response("{}", { status, headers: status === 429 ? { "Retry-After": "12" } : {} }));
      await streamChat(REQ, { onEvent: (e) => events.push(e), fetchImpl });
      expect(events[0]).toMatchObject({ event: "error", code });
      if (status === 429) expect(events[0]).toMatchObject({ retry_after: 12 });
      expect(events[1]).toEqual({ event: "done", reason: "error" });
    }
  });

  it("reports an unreachable service as network, a stream cut after it answered as provider", async () => {
    const down: AgentEvent[] = [];
    await streamChat(REQ, {
      onEvent: (e) => down.push(e),
      fetchImpl: vi.fn(async () => {
        throw new TypeError("Failed to fetch");
      }),
    });
    expect(down.map((e) => (e.event === "error" ? e.code : e.event))).toEqual(["network", "done"]);

    const cutEvents: AgentEvent[] = [];
    const reason = await streamChat(REQ, { onEvent: (e) => cutEvents.push(e), fetchImpl: sseFetch(toSse(contract.exemple_flux.evenements.slice(0, 3))) });
    expect(reason).toBe("error");
    expect(cutEvents.slice(-2)).toEqual([
      { event: "error", code: "provider", message: "", retry_after: null },
      { event: "done", reason: "error" },
    ]);
  });

  it("cuts a silent stream after the idle delay", async () => {
    const fetchImpl = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    );
    const events: AgentEvent[] = [];
    const reason = await streamChat(REQ, { onEvent: (e) => events.push(e), fetchImpl, idleMs: 20 });
    expect(reason).toBe("timeout");
    expect(events).toEqual([
      { event: "error", code: "timeout", message: "", retry_after: null },
      { event: "done", reason: "timeout" },
    ]);
  });

  it("ends silently when the caller aborts", async () => {
    const ctrl = new AbortController();
    const fetchImpl = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    );
    const events: AgentEvent[] = [];
    const p = streamChat(REQ, { onEvent: (e) => events.push(e), fetchImpl, signal: ctrl.signal });
    ctrl.abort();
    expect(await p).toBe("aborted");
    expect(events).toEqual([]);
  });
});

describe("fake back end", () => {
  setFakePace(0);
  it("replays the example stream of the contract through the real parser", async () => {
    const events: AgentEvent[] = [];
    await streamChat(REQ, { onEvent: (e) => events.push(e), fetchImpl: fakeFetch });
    expect(events).toEqual(contract.exemple_flux.evenements.map((e) => (e.event === "meta" ? { ...e, provider: "free" } : e)));
  });

  it("follows the event order of the contract in every scenario", async () => {
    for (const q of ["provinces au-dessus de 20 %", "comparer Yaadga non vérifié", "audio en mooré", "quota", "coupure"]) {
      const events: AgentEvent[] = [];
      await streamChat({ ...REQ, messages: [{ role: "user", content: q }] }, { onEvent: (e) => events.push(e), fetchImpl: fakeFetch });
      expect(events[0].event, q).toBe("meta");
      expect(events[events.length - 1].event, q).toBe("done");
      const open = new Set<string>();
      for (const e of events) {
        if (e.event === "tool_start") open.add(e.id);
        if (e.event === "tool_end") open.delete(e.id);
        if (e.event === "ui" || e.event === "chart" || e.event === "report" || e.event === "audio") expect(open.size, q).toBe(1);
      }
    }
  });

  it("answers status and translation like the contract", async () => {
    const st = await fetchStatus({ fetchImpl: fakeFetch });
    expect(st.kind).toBe("online");
    const tr = await translateText("Bonjour.", { fetchImpl: fakeFetch });
    expect(tr).toEqual({ text: null, complete: false });
  });
});

describe("status", () => {
  it("gives the guided state when the service is missing or down", async () => {
    expect(await fetchStatus({ fetchImpl: vi.fn(async () => new Response("", { status: 404 })) })).toEqual({
      kind: "guide",
      status: null,
      reason: "unreachable",
    });
    const guide = { mode: "guide", providers: [], translate: false, contract: "1.0.0" };
    expect(await fetchStatus({ fetchImpl: vi.fn(async () => Response.json(guide)) })).toMatchObject({ kind: "guide", reason: "no_llm" });
  });
});

describe("turn reducer", () => {
  it("builds a turn from the example stream", () => {
    let s = EMPTY_TURN;
    for (const e of contract.exemple_flux.evenements) s = reduceTurn(s, e, e.event === "ui" ? { changed: true, truncated: false } : undefined);
    expect(s.tools.map((t) => [t.name, t.status, t.durationMs])).toEqual([
      ["unit_profile", "ok", 38],
      ["ui_highlight", "ok", 2],
      ["make_chart", "ok", 21],
    ]);
    expect(s.ui).toHaveLength(1);
    expect(s.outputs.map((o) => o.kind)).toEqual(["chart"]);
    expect(s.text).toMatch(/^Loroum \(Yaadga\)/);
    expect(s.citations.map((c) => c.href)).toEqual(["/methode#modele-fiabilite", "/methode#ecretage"]);
    expect(s.check).toEqual({ status: "ok", unverified: [] });
    expect(s.done).toBe("end");
  });

  it("starts the text again after a check retry, and closes unfinished steps", () => {
    let s = reduceTurn(EMPTY_TURN, { event: "tool_start", id: "t1", name: "rank_units", label_fr: "Classement", args: {} });
    s = reduceTurn(s, { event: "delta", text: "Première version 12,5." });
    s = reduceTurn(s, { event: "check", status: "retry", unverified: ["12,5"] });
    s = reduceTurn(s, { event: "delta", text: "Seconde " });
    s = reduceTurn(s, { event: "delta", text: "version." });
    expect(s.text).toBe("Seconde version.");
    s = reduceTurn(s, { event: "done", reason: "error" });
    expect(s.tools[0].status).toBe("error");
  });

  it("keeps internal citations only", () => {
    const s = reduceTurn(EMPTY_TURN, {
      event: "citations",
      citations: [
        { id: "a", title: "A", href: "/methode#a" },
        { id: "b", title: "B", href: "https://exemple.org" },
        { id: "c", title: "C", href: "//exemple.org" },
      ],
    });
    expect(s.citations.map((c) => c.id)).toEqual(["a"]);
    expect(isInternalHref("javascript:alert(1)")).toBe(false);
  });
});

describe("minimal Markdown", () => {
  it("reads paragraphs, lists and bold, never HTML", () => {
    const blocks = parseBlocks("Intro **forte**.\n\n- un\n- deux <b>x</b>\n\n1. a\n2. b\nFin");
    expect(blocks.map((b) => b.kind)).toEqual(["p", "ul", "ol", "p"]);
    expect(blocks[0]).toEqual({
      kind: "p",
      inline: [
        { kind: "text", text: "Intro " },
        { kind: "bold", children: [{ kind: "text", text: "forte" }] },
        { kind: "text", text: "." },
      ],
    });
    expect(blocks[1]).toMatchObject({ kind: "ul", items: [[{ text: "un" }], [{ text: "deux <b>x</b>" }]] });
  });

  it("marks unverified numbers, not the same digits inside a longer number", () => {
    const inline = parseInline("Yatenga 14,0 % et 114,02 % ; encore **14,0**", ["14,0"]);
    expect(inline.filter((n) => n.kind === "unverified")).toHaveLength(1);
    const bold = inline.find((n) => n.kind === "bold");
    expect(bold).toEqual({ kind: "bold", children: [{ kind: "unverified", text: "14,0" }] });
  });
});

describe("helpers", () => {
  it("removes the long dashes written by the model", () => {
    const en = String.fromCharCode(0x2013);
    const em = String.fromCharCode(0x2014);
    const nbh = String.fromCharCode(0x2011);
    expect(tidyDashes(`Liptako ${en} abandon`)).toBe("Liptako, abandon");
    expect(tidyDashes(`2021${nbh}2022 et 6${en}8 ${em} fin`)).toBe("2021-2022 et 6-8, fin");
  });

  it("cuts a text for translation at sentence ends", () => {
    const s = "Phrase un. ".repeat(80);
    const parts = chunkForTranslation(s, 600);
    expect(parts.every((p) => p.length <= 600)).toBe(true);
    expect(parts.join(" ").replace(/\s+/g, " ")).toBe(s.trim());
    expect(chunkForTranslation("x".repeat(1300), 600).map((p) => p.length)).toEqual([600, 600, 100]);
  });

  it("keeps at most 8 messages, the last from the user", () => {
    const h = Array.from({ length: 11 }, (_, i) => ({ role: i % 2 ? ("assistant" as const) : ("user" as const), content: `m${i}` }));
    const out = buildMessages([...h, { role: "assistant", content: "" }]);
    expect(out).toHaveLength(8);
    expect(out[out.length - 1]).toEqual({ role: "user", content: "m10" });
    expect(buildMessages([{ role: "user", content: "x".repeat(5000) }])[0].content).toHaveLength(4000);
  });

  it("describes the map changes", () => {
    expect(describeUi({ action: { type: "highlight", pcodes: ["BF5401", "BF6403"] }, changed: true, truncated: false })).toEqual({
      key: "ui.surbrillance.province",
      vars: { count: 2 },
    });
    expect(commonLevel(["BF54", "BF5401"])).toBe("zone");
    expect(commonLevel(["R13_BF05"])).toBe("region13");
    expect(describeUi({ action: { type: "clear" }, changed: true, truncated: false }).key).toBe("ui.effacer.all");
  });
});

describe("what an answer speaks of", () => {
  it("reads the indicator and the year of a data tool", async () => {
    const { dataViewOf } = await import("../agent");
    expect(dataViewOf("rank_units", { ind: "abandon_primaire", n: 5 }, "6 unité(s) sur 47, Taux d'abandon, 2024/25", 2024)).toEqual({
      ind: "abandon_primaire",
      year: 2024,
    });
    expect(dataViewOf("rank_units", { ind: "redoublement_primaire", year: 2022 }, null, 2024)).toEqual({ ind: "redoublement_primaire", year: 2022 });
    expect(dataViewOf("screen_units", { filtre: { preset: "vigilance" } }, "19 province(s) retenue(s)", 2024)).toEqual({
      ind: "abandon_primaire",
      year: 2024,
    });
    expect(dataViewOf("unit_profile", { pcode: "BF5401" }, "Loroum, province, prévision 2024/25", 2024)).toBeNull();
  });

  it("writes plurals for the reader", async () => {
    const { plural } = await import("../agent");
    expect(plural("6 unité(s) trouvée(s)")).toBe("6 unités trouvées");
    expect(plural("1 passage(s) de la méthode")).toBe("1 passage de la méthode");
  });

  it("keeps public pages only, one entry per section", async () => {
    const { publicCitations } = await import("../agent");
    const out = publicCitations(
      [
        { id: "a", title: "Taux d'abandon", href: "/methode#sources", excerpt: null },
        { id: "b", title: "Population", href: "/methode#sources", excerpt: null },
        { id: "c", title: "Contrat de l'API", href: "/methode#code", excerpt: null },
        { id: "d", title: "Le modèle", href: "/methode#modele-fiabilite", excerpt: null },
      ],
      "Sources des données",
    );
    expect(out.map((c) => c.title)).toEqual(["Sources des données", "Le modèle"]);
    expect(out[0].excerpt).toBe("Taux d'abandon, Population");
  });

  it("tells an answer reduced to a name from a real answer", async () => {
    const { isThinAnswer } = await import("../agent");
    expect(isThinAnswer("")).toBe(true);
    expect(isThinAnswer("Nahouri")).toBe(true);
    expect(isThinAnswer("Loroum : 27,9 % prévu en 2024/25.")).toBe(false);
  });
});
