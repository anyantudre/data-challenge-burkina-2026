// Static catalogue of the interface messages, one namespace per file (one file per lot).
// French is the reference; Mooré is generated from it (machine translation, not reviewed) and
// falls back to French key by key.
import frAssistant from "./fr/assistant.json";
import frAtlas from "./fr/atlas.json";
import frCommon from "./fr/common.json";
import frDecision from "./fr/decision.json";
import frShell from "./fr/shell.json";

export const NAMESPACES = ["common", "shell", "atlas", "decision", "assistant"] as const;
export type Namespace = (typeof NAMESPACES)[number];
export type Messages = Readonly<Record<string, string>>;
export type Catalog = Partial<Record<Namespace, Messages>>;

export const FR: Record<Namespace, Messages> = {
  common: frCommon,
  shell: frShell,
  atlas: frAtlas,
  decision: frDecision,
  assistant: frAssistant,
};

// Mooré branching point: once messages/mos/<ns>.json exist, import them here, e.g.
//   import mosCommon from "./mos/common.json";  ...  common: mosCommon,
// A namespace left out falls back to French.
export const MOS: Catalog = {};
