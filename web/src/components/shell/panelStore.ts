// State of the right panel shared by the top bar (fold button) and RightTabs: unfolded or not on
// wide screens (kept in the URL as `droite=0`), and requests to raise the bottom sheet on phones
// (bottom bar entries Décider and Assistant).
import { useSyncExternalStore } from "react";
import type { SheetHeight } from "@/lib/sheet";

export interface PanelState {
  open: boolean;
  /** Last request to show the sheet at a height; `n` changes on every request. */
  raise: { height: SheetHeight; n: number } | null;
}

const RIGHT_PARAM = "droite";
const SERVER: PanelState = { open: true, raise: null };
let state: PanelState = SERVER;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function writeParam(open: boolean) {
  try {
    const params = new URLSearchParams(window.location.search);
    if (open) params.delete(RIGHT_PARAM);
    else params.set(RIGHT_PARAM, "0");
    const qs = params.toString().replace(/%2C/gi, ",").replace(/%3A/gi, ":");
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${qs ? `?${qs}` : ""}${window.location.hash}`);
  } catch {
    /* no history */
  }
}

export const panelStore = {
  get: (): PanelState => state,
  subscribe(l: () => void) {
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  },
  /** Unfolded state read from the URL (once, when the panel mounts). */
  readUrl() {
    const open = new URLSearchParams(window.location.search).get(RIGHT_PARAM) !== "0";
    if (open !== state.open) {
      state = { ...state, open };
      emit();
    }
  },
  setOpen(open: boolean) {
    if (open === state.open) return;
    state = { ...state, open };
    writeParam(open);
    emit();
  },
  raise(height: SheetHeight) {
    state = { ...state, raise: { height, n: (state.raise?.n ?? 0) + 1 } };
    emit();
  },
};

export function usePanel(): PanelState {
  return useSyncExternalStore(panelStore.subscribe, panelStore.get, () => SERVER);
}
