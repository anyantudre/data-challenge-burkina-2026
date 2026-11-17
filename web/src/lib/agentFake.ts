// Fake back end of the assistant, active with `agent=fake` in the URL (development and tests,
// never in production). It answers /agent/status, /agent/translate and /agent/chat with streams
// that follow docs/agent-contract.md, sent as real SSE text cut at arbitrary points, with `: ping`
// comments, so that the real parser of lib/agent.ts is exercised.
//
// The default stream is `exemple_flux` of docs/agent-contract-cases.json (Loroum). The other
// scenarios use values read from the warehouse through the atlas API (GET
// /indicators/abandon_primaire/values?level=province, forecast 2024/25), rounded as the API
// serves them; no figure is made up. The scenario is picked from words of the last question.
import { CONTRACT_VERSION, type AgentEvent, type AgentStatus, type ChatRequest, type ChartPoint } from "./agentTypes";

type Ev = AgentEvent;

const META = (session: string, mode: "llm" | "guide" = "llm"): Ev => ({
  event: "meta",
  session_id: session,
  mode,
  provider: mode === "llm" ? "free" : null,
  model: null,
  lang: "fr",
  contract: CONTRACT_VERSION,
});

const NB = "\u00a0";

// ---------- scenario: example stream of the contract (Loroum, BF5401) ----------

const LOROUM_POINTS: ChartPoint[] = [
  { year: 2016, value: 13.08, lo: null, hi: null, kind: "observed", signale: false },
  { year: 2017, value: 39.39, lo: null, hi: null, kind: "observed", signale: false },
  { year: 2018, value: 23.79, lo: null, hi: null, kind: "observed", signale: false },
  { year: 2019, value: 31.99, lo: null, hi: null, kind: "observed", signale: false },
  { year: 2020, value: 97.6, lo: null, hi: null, kind: "observed", signale: true },
  { year: 2021, value: 0.0, lo: null, hi: null, kind: "observed", signale: true },
  { year: 2022, value: 0.69, lo: null, hi: null, kind: "observed", signale: false },
  { year: 2023, value: 34.34, lo: null, hi: null, kind: "observed", signale: false },
  { year: 2024, value: 27.89, lo: 6.31, hi: 79.38, kind: "forecast", signale: false },
];

const SOURCE_DGESS = "DGESS, annuaires statistiques du primaire 2017/18 à 2024/25";

// A failed step (`echec` in the question): the audio file is looked for and missing; the answer goes
// on without it, as the trace and the answer say.
const FAILED_AUDIO: Ev[] = [
  { event: "tool_start", id: "t1b", name: "moore_audio", label_fr: "Audio en mooré", args: { pcode: "BF5401" } },
  { event: "tool_end", id: "t1b", name: "moore_audio", ok: false, duration_ms: 12, summary_fr: "Fichier audio introuvable" },
];

function loroum(session: string, failed = false): Ev[] {
  return [
    META(session),
    { event: "tool_start", id: "t1", name: "unit_profile", label_fr: "Profil d'une unité", args: { pcode: "BF5401", inds: [] } },
    {
      event: "tool_end",
      id: "t1",
      name: "unit_profile",
      ok: true,
      duration_ms: 38,
      summary_fr: `Loroum, province de Yaadga${NB}: série 2016/17 à 2023/24 et prévision 2024/25`,
    },
    ...(failed ? FAILED_AUDIO : []),
    { event: "tool_start", id: "t2", name: "ui_highlight", label_fr: "Surbrillance sur la carte", args: { pcodes: ["BF5401"], label: "Loroum" } },
    { event: "ui", action: { type: "highlight", pcodes: ["BF5401"], mode: "replace", label: "Loroum", recadrer: true } },
    { event: "tool_end", id: "t2", name: "ui_highlight", ok: true, duration_ms: 2, summary_fr: "1 province surlignée" },
    { event: "tool_start", id: "t3", name: "make_chart", label_fr: "Graphique", args: { kind: "line", ind: "abandon_primaire", pcodes: ["BF5401"] } },
    {
      event: "chart",
      chart: {
        kind: "line",
        title: "Taux d'abandon au primaire, Loroum",
        unit: "%",
        series: [{ pcode: "BF5401", name: "Loroum", points: LOROUM_POINTS }],
        source: SOURCE_DGESS,
      },
    },
    { event: "tool_end", id: "t3", name: "make_chart", ok: true, duration_ms: 21, summary_fr: "Courbe de 9 points" },
    { event: "delta", text: `Loroum (Yaadga)${NB}: taux d'abandon prévu de 27,9${NB}% en 2024/25, classe «${NB}très élevé${NB}», ` },
    { event: "delta", text: `2e sur 47 provinces. L'intervalle à 80${NB}% va de 6,3 à 79,4${NB}%. ` },
    {
      event: "delta",
      text: "Les valeurs de 2020/21 et 2021/22 sont signalées (écoles fermées, taux écrêté à 0) et se lisent avec prudence.",
    },
    {
      event: "citations",
      citations: [
        { id: "methode:modele", title: "Le modèle de prévision", href: "/methode#modele-fiabilite", excerpt: null },
        { id: "methode:ecretage", title: "Écrêtage à 0 et taux recalculé", href: "/methode#ecretage", excerpt: null },
      ],
    },
    { event: "check", status: "ok", unverified: [] },
    { event: "done", reason: "end" },
  ];
}

// ---------- scenario: provinces above 20 % in the 2024/25 forecast ----------

// pcode, name, forecast 2024/25, lower and upper bound of the 80 % interval, estimated value.
const ABOVE_20: [string, string, number, number, number, boolean][] = [
  ["BF6403", "Yagha", 37.48, 8.74, 100.0, false],
  ["BF5401", "Loroum", 27.89, 6.31, 79.38, false],
  ["BF6001", "Dyamongou", 27.25, 6.15, 77.6, true],
  ["BF6002", "Gobnangou", 27.25, 6.15, 77.6, true],
  ["BF5901", "Djelgodji", 23.11, 5.1, 66.08, true],
  ["BF5902", "Karo-Peli", 23.11, 5.1, 66.08, true],
  ["BF6402", "Séno", 21.02, 4.57, 60.28, false],
];

function above20(session: string): Ev[] {
  const pcodes = ABOVE_20.map((r) => r[0]);
  return [
    META(session),
    {
      event: "tool_start",
      id: "t1",
      name: "screen_units",
      label_fr: "Filtre multicritère",
      args: { filtre: { criteres: [{ indicateur: "abandon_primaire", op: ">=", seuil: 20, annee: 2024 }], preset: null } },
    },
    { event: "tool_end", id: "t1", name: "screen_units", ok: true, duration_ms: 64, summary_fr: "7 provinces sur 47 retenues" },
    { event: "tool_start", id: "t2", name: "ui_highlight", label_fr: "Surbrillance sur la carte", args: { pcodes } },
    {
      event: "ui",
      action: { type: "highlight", pcodes, mode: "replace", label: `Prévision 2024/25 au moins 20${NB}%`, recadrer: true },
    },
    { event: "tool_end", id: "t2", name: "ui_highlight", ok: true, duration_ms: 3, summary_fr: "7 provinces surlignées" },
    { event: "tool_start", id: "t3", name: "make_chart", label_fr: "Graphique", args: { kind: "bar", ind: "abandon_primaire", pcodes } },
    {
      event: "chart",
      chart: {
        kind: "bar",
        title: "Abandon au primaire prévu en 2024/25",
        unit: "%",
        series: ABOVE_20.map(([pcode, name, value, lo, hi]) => ({
          pcode,
          name,
          points: [{ year: 2024, value, lo, hi, kind: "forecast", signale: false }],
        })),
        source: "Prévision de l'atlas à partir des annuaires DGESS 2017/18 à 2024/25",
      },
    },
    { event: "tool_end", id: "t3", name: "make_chart", ok: true, duration_ms: 18, summary_fr: "Barres pour 7 provinces" },
    {
      event: "tool_start",
      id: "t4",
      name: "make_report",
      label_fr: "Rapport",
      args: { pcodes: ["BF6403", "BF5401", "BF6402"], inds: ["abandon_primaire", "taux_achevement_primaire", "redoublement_primaire"] },
    },
    {
      event: "report",
      report: {
        title: "Provinces les plus exposées en 2024/25",
        href: "/rapport?u=BF6403,BF5401,BF6402&i=abandon_primaire,taux_achevement_primaire,redoublement_primaire&t=Provinces%20les%20plus%20expos%C3%A9es%20en%202024%2F25",
        pcodes: ["BF6403", "BF5401", "BF6402"],
        inds: ["abandon_primaire", "taux_achevement_primaire", "redoublement_primaire"],
      },
    },
    { event: "tool_end", id: "t4", name: "make_report", ok: true, duration_ms: 5, summary_fr: "Lien vers un rapport de 3 provinces" },
    { event: "delta", text: `Sept provinces sur 47 ont un taux d'abandon prévu d'au moins 20${NB}% en 2024/25${NB}:\n\n` },
    { event: "delta", text: `- **Yagha**, 37,5${NB}%, la plus élevée${NB};\n- **Loroum**, 27,9${NB}%${NB};\n` },
    { event: "delta", text: `- Dyamongou et Gobnangou, valeurs estimées reprises de l'ancienne province de la Tapoa${NB};\n` },
    { event: "delta", text: `- Djelgodji et Karo-Peli, valeurs estimées reprises de l'ancienne province du Soum${NB};\n- **Séno**, 21${NB}%.\n\n` },
    {
      event: "delta",
      text: "Les intervalles à 80\u00a0% sont larges\u00a0: ces rangs indiquent où regarder en premier, à vérifier sur le terrain.",
    },
    {
      event: "citations",
      citations: [
        { id: "methode:modele", title: "Le modèle de prévision", href: "/methode#modele-fiabilite", excerpt: null },
        { id: "methode:limites", title: "Limites", href: "/methode#limites", excerpt: null },
      ],
    },
    { event: "check", status: "ok", unverified: [] },
    { event: "done", reason: "end" },
  ];
}

// ---------- scenario: Loroum among the provinces of Yaadga ----------

// pcode, name, forecast 2024/25.
const YAADGA: [string, string, number][] = [
  ["BF5401", "Loroum", 27.89],
  ["BF5403", "Yatenga", 14.01],
  ["BF5404", "Zondoma", 9.95],
  ["BF5402", "Passoré", 7.76],
];

function yaadga(session: string, unverified: boolean): Ev[] {
  const pcodes = YAADGA.map((r) => r[0]);
  const ev: Ev[] = [
    META(session),
    { event: "tool_start", id: "t1", name: "rank_units", label_fr: "Classement", args: { ind: "abandon_primaire", year: 2024, parent: "BF54" } },
    { event: "tool_end", id: "t1", name: "rank_units", ok: true, duration_ms: 41, summary_fr: "4 provinces de Yaadga classées" },
    { event: "tool_start", id: "t2", name: "ui_highlight", label_fr: "Surbrillance sur la carte", args: { pcodes, label: "Provinces de Yaadga" } },
    { event: "ui", action: { type: "highlight", pcodes, mode: "replace", label: "Provinces de Yaadga", recadrer: true } },
    { event: "tool_end", id: "t2", name: "ui_highlight", ok: true, duration_ms: 2, summary_fr: "4 provinces surlignées" },
    { event: "tool_start", id: "t3", name: "make_chart", label_fr: "Graphique", args: { kind: "bar", ind: "abandon_primaire", pcodes } },
    {
      event: "chart",
      chart: {
        kind: "bar",
        title: "Abandon prévu en 2024/25, provinces de Yaadga",
        unit: "%",
        series: YAADGA.map(([pcode, name, value]) => ({
          pcode,
          name,
          points: [{ year: 2024, value, lo: null, hi: null, kind: "forecast", signale: false }],
        })),
        source: "Prévision de l'atlas à partir des annuaires DGESS 2017/18 à 2024/25",
      },
    },
    { event: "tool_end", id: "t3", name: "make_chart", ok: true, duration_ms: 16, summary_fr: "Barres pour 4 provinces" },
    {
      event: "delta",
      text: `Dans la région de Yaadga, Loroum a la prévision la plus élevée pour 2024/25 (27,9${NB}%), devant Yatenga (14,0${NB}%). `,
    },
    { event: "delta", text: `Suivent Zondoma (10,0${NB}%, arrondi) et Passoré (7,8${NB}%).` },
    { event: "citations", citations: [{ id: "methode:modele", title: "Le modèle de prévision", href: "/methode#modele-fiabilite", excerpt: null }] },
  ];
  // `non vérifié` in the question: shows how the front underlines a number the guard could not match.
  ev.push(unverified ? { event: "check", status: "unverified", unverified: ["14,0"] } : { event: "check", status: "ok", unverified: [] });
  ev.push({ event: "done", reason: "end" });
  return ev;
}

// ---------- scenario: audio summary in Mooré ----------

function audio(session: string): Ev[] {
  return [
    META(session),
    { event: "tool_start", id: "t1", name: "moore_audio", label_fr: "Audio en mooré", args: { pcode: "BF5401" } },
    {
      event: "audio",
      audio: { pcode: "BF5401", url: "/audio/BF5401.mp3", lang: "mos", text_fr: null, text_mos: null, voix_synthese: true, traduction_auto: true },
    },
    { event: "tool_end", id: "t1", name: "moore_audio", ok: true, duration_ms: 4, summary_fr: "Fichier précalculé" },
    { event: "delta", text: "Voici le résumé audio de Loroum en mooré, lu par une voix de synthèse." },
    { event: "citations", citations: [{ id: "methode:doc", title: "Usage de l'IA", href: "/methode#usage-ia", excerpt: null }] },
    { event: "check", status: "ok", unverified: [] },
    { event: "done", reason: "end" },
  ];
}

// ---------- scenario: errors ----------

function quota(session: string): Ev[] {
  return [
    META(session),
    {
      event: "error",
      code: "quota",
      message: "Limite d'utilisation atteinte. Réessayez plus tard ou utilisez le mode guidé.",
      retry_after: 30,
    },
    { event: "done", reason: "error" },
  ];
}

function brokenStream(session: string): Ev[] {
  // The connection drops after a tool started: no done event (the client must close the turn).
  return [META(session), { event: "tool_start", id: "t1", name: "unit_profile", label_fr: "Profil d'une unité", args: { pcode: "BF5401" } }];
}

// ---------- scenario: an answer reduced to the unit name (Nahouri, BF5102) ----------

function bare(session: string): Ev[] {
  return [
    META(session),
    { event: "tool_start", id: "t1", name: "unit_profile", label_fr: "Profil d'une unité", args: { pcode: "BF5102", inds: [] } },
    { event: "tool_end", id: "t1", name: "unit_profile", ok: true, duration_ms: 31, summary_fr: `Nahouri, province${NB}: 9 indicateur(s)` },
    { event: "tool_start", id: "t2", name: "ui_select_unit", label_fr: "Fiche d'une unité", args: { pcode: "BF5102" } },
    { event: "ui", action: { type: "select_unit", pcode: "BF5102" } },
    { event: "tool_end", id: "t2", name: "ui_select_unit", ok: true, duration_ms: 1, summary_fr: "Fiche de Nahouri" },
    { event: "delta", text: "Nahouri" },
    { event: "check", status: "ok", unverified: [] },
    { event: "done", reason: "end" },
  ];
}

function pick(req: ChatRequest): Ev[] {
  const q = (req.messages[req.messages.length - 1]?.content ?? "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "");
  const s = req.session_id;
  if (/quota/.test(q)) return quota(s);
  if (/coupure/.test(q)) return brokenStream(s);
  if (/nahouri/.test(q)) return bare(s);
  if (/moore|audio|ecouter/.test(q)) return audio(s);
  if (/compar|yaadga|autres provinces/.test(q)) return yaadga(s, /non verifie/.test(q));
  if (/depass|20 ?%|20\s|priorit|plus eleve|plus exposee/.test(q)) return above20(s);
  return loroum(s, /echec/.test(q));
}

// ---------- SSE serialisation ----------

export function toSse(events: Ev[], pingEvery = 3): string[] {
  const frames: string[] = [];
  events.forEach((ev, i) => {
    if (i > 0 && i % pingEvery === 0) frames.push(": ping\n\n");
    frames.push(`event: ${ev.event}\ndata: ${JSON.stringify(ev)}\n\n`);
  });
  return frames;
}

/** Cuts the frames into chunks of uneven sizes (a frame may span several chunks). */
export function cut(frames: string[], sizes = [7, 61, 13, 120, 3, 44]): string[] {
  const text = frames.join("");
  const out: string[] = [];
  let i = 0;
  let k = 0;
  while (i < text.length) {
    const n = sizes[k++ % sizes.length];
    out.push(text.slice(i, i + n));
    i += n;
  }
  return out;
}

// Pace of the replay (1: watchable in the browser; 0: tests).
let pace = 1;
export function setFakePace(factor: number): void {
  pace = Math.max(0, factor);
}

const delay = (ms: number, signal?: AbortSignal | null) =>
  new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(new DOMException("aborted", "AbortError"));
    const t = setTimeout(resolve, ms * pace);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(t);
        reject(new DOMException("aborted", "AbortError"));
      },
      { once: true },
    );
  });

function sseResponse(events: Ev[], signal?: AbortSignal | null): Response {
  const enc = new TextEncoder();
  const frames = toSse(events);
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        for (const frame of frames) {
          // Tool steps take longer than text deltas, so that the trace can be watched.
          await delay(frame.includes('"tool_') ? 380 : frame.includes('"delta"') ? 140 : 90, signal);
          for (const part of cut([frame])) controller.enqueue(enc.encode(part));
        }
        controller.close();
      } catch (err) {
        controller.error(err);
      }
    },
  });
  return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache" } });
}

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

export const FAKE_STATUS: AgentStatus = {
  mode: "llm",
  providers: [{ name: "free", configured: true, model: "simulation" }],
  translate: false,
  contract: CONTRACT_VERSION,
};

/** fetch() of the fake back end: same signature, same answers as the contract. */
export async function fakeFetch(url: string, init?: RequestInit): Promise<Response> {
  const path = new URL(url, "http://local").pathname;
  if (path.endsWith("/agent/status")) {
    await delay(300, init?.signal);
    return json(FAKE_STATUS);
  }
  if (path.endsWith("/agent/translate")) {
    await delay(400, init?.signal);
    // No Mooré is written here: without the translation service the server answers `none`.
    return json({ text_mos: null, source: "none", mention: "traduction automatique, non relue" });
  }
  if (path.endsWith("/agent/chat")) {
    let req: ChatRequest;
    try {
      req = JSON.parse(String(init?.body ?? "")) as ChatRequest;
    } catch {
      return json({ detail: "invalid" }, 422);
    }
    if (!req?.messages?.length) return json({ detail: "invalid" }, 422);
    return sseResponse(pick(req), init?.signal);
  }
  return json({ detail: "Not Found" }, 404);
}
