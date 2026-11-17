// Bottom sheet of the right panel on phones and tablets (RightTabs, shell.module.css): how much of
// a box (the map) it hides, so a fit can keep the units it frames in the part still on screen, and
// how far to scroll the page so that part is large enough.
// The sheet moves with a transform; the place used is the one it comes to rest at, not the one it
// passes through during the transition, so a fit made when the height changes is right at once.

export type SheetHeight = "basse" | "moitie" | "haute";

/** Sizes set on the shell in shell.module.css (custom properties, in pixels). */
export interface SheetSizes {
  /** --sheet-peek: what the low sheet shows. */
  peek: number;
  /** --sheet-mid-min: what the mid sheet shows at least, when the sheet is tall enough. */
  midMin: number;
  /** --sheet-high-gap: what the high sheet keeps hidden below its bottom edge. */
  highGap: number;
}

/**
 * Height of the sheet shown above its bottom edge at rest, as set in shell.module.css: the peek
 * (low), half the sheet but at least `midMin` (mid), the sheet less `highGap` (high).
 */
export function sheetShown(state: string | null | undefined, height: number, sizes: SheetSizes): number {
  const high = Math.max(0, height - sizes.highGap);
  if (state === "haute") return high;
  if (state === "moitie") return Math.max(height / 2, Math.min(sizes.midMin, high));
  return Math.min(Math.max(0, sizes.peek), height);
}

/** Pixels at the bottom of a box (top, bottom) hidden by a sheet whose top edge is at `sheetTop`. */
export function coveredBottom(boxTop: number, boxBottom: number, sheetTop: number): number {
  return Math.max(0, boxBottom - Math.max(boxTop, sheetTop));
}

/**
 * Top and bottom paddings of a fit in a box of `height` pixels whose bottom `cover` pixels are
 * hidden: the bottom one is `base` plus the hidden part. When fewer than `minView` pixels are left
 * between them, the top padding gives way first (down to `minTop`: a chip may lie over the unit,
 * the sheet may not), then the bottom one (never under `base`: the fit never inverts).
 */
export function fitPadding(
  height: number,
  top: number,
  base: number,
  cover: number,
  minView: number,
  minTop = 8,
): { top: number; bottom: number } {
  let bottom = base + Math.max(0, cover);
  let t = top;
  if (height - t - bottom < minView) t = Math.max(Math.min(minTop, top), height - bottom - minView);
  if (height - t - bottom < minView) bottom = Math.max(base, height - t - minView);
  return { top: t, bottom };
}

/**
 * Scroll (pixels, positive = down) that brings a box (top, bottom) into the strip between
 * `viewTop` (top of the scrolling area) and `sheetTop`, when less than `need` pixels of it are
 * seen there: the whole box just above the sheet if it fits, else its top at the top of the strip.
 * Zero when enough of it is seen already.
 */
export function revealDelta(boxTop: number, boxBottom: number, sheetTop: number, viewTop: number, need: number): number {
  const seen = Math.min(boxBottom, sheetTop) - Math.max(boxTop, viewTop);
  if (seen >= Math.min(need, boxBottom - boxTop)) return 0;
  const target = sheetTop - (boxBottom - boxTop) >= viewTop ? sheetTop - (boxBottom - boxTop) : viewTop;
  return boxTop - target;
}

/** Vertical translation of a computed `transform` (matrix or matrix3d), 0 for none. */
export function translateYOf(transform: string | null | undefined): number {
  const m = /^matrix(3d)?\(([^)]*)\)$/.exec((transform ?? "").trim());
  if (!m) return 0;
  const v = m[2].split(",").map((x) => parseFloat(x));
  const y = m[1] ? v[13] : v[5];
  return Number.isFinite(y) ? y : 0;
}

function px(cs: CSSStyleDeclaration, name: string): number {
  return parseFloat(cs.getPropertyValue(name)) || 0;
}

/**
 * Viewport position of the sheet's top edge at rest, or null when there is no sheet or when the
 * panel is a column beside the page (wide screens: not fixed) or not laid out (print, hidden).
 */
export function sheetRestTop(doc: Document = document): number | null {
  const el = doc.querySelector<HTMLElement>("aside[data-sheet]");
  const view = doc.defaultView;
  if (!el || !view) return null;
  const cs = view.getComputedStyle(el);
  if (cs.position !== "fixed" || cs.display === "none") return null;
  const r = el.getBoundingClientRect();
  if (r.height <= 0 || el.getClientRects().length === 0) return null;
  // Current vertical shift (mid transition included): the rectangle less it is the untranslated box.
  const bottom = r.top - translateYOf(cs.transform) + r.height;
  const sizes = { peek: px(cs, "--sheet-peek"), midMin: px(cs, "--sheet-mid-min"), highGap: px(cs, "--sheet-high-gap") };
  return bottom - sheetShown(el.dataset.sheet, r.height, sizes);
}

/** Pixels at the bottom of `box` (a viewport rectangle) hidden by the sheet at rest. */
export function sheetCover(box: { top: number; bottom: number }, doc: Document = document): number {
  const top = sheetRestTop(doc);
  return top === null ? 0 : coveredBottom(box.top, box.bottom, top);
}

function scrollParent(el: HTMLElement): HTMLElement | null {
  for (let p = el.parentElement; p; p = p.parentElement) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === "auto" || oy === "scroll") && p.scrollHeight > p.clientHeight) return p;
  }
  return null;
}

/**
 * Phones: scrolls the page (instantly) so that at least `need` pixels of `el` are seen above the
 * sheet at rest. Returns whether it scrolled. Nothing on wide screens.
 */
export function revealAboveSheet(el: HTMLElement, need: number): boolean {
  const top = sheetRestTop(el.ownerDocument);
  if (top === null) return false;
  const sc = scrollParent(el);
  if (!sc) return false;
  const box = el.getBoundingClientRect();
  const viewTop = Math.max(0, sc.getBoundingClientRect().top);
  const delta = revealDelta(box.top, box.bottom, top, viewTop, need);
  if (!delta) return false;
  const next = Math.min(sc.scrollHeight - sc.clientHeight, Math.max(0, sc.scrollTop + delta));
  if (Math.abs(next - sc.scrollTop) < 1) return false;
  sc.scrollTop = next;
  return true;
}

/** Calls `fn` whenever the sheet changes height (the `data-sheet` attribute); returns the stop. */
export function onSheetChange(fn: () => void, doc: Document = document): () => void {
  if (typeof MutationObserver === "undefined" || !doc.body) return () => {};
  // Watched from the body: the aside can be mounted again.
  const mo = new MutationObserver(fn);
  mo.observe(doc.body, { subtree: true, attributes: true, attributeFilter: ["data-sheet"] });
  return () => mo.disconnect();
}
