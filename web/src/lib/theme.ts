// Colour theme: light by default, dark only by choice (theme button, stored choice, `?theme=dark`),
// never from the system preference. The theme is the `data-theme` attribute of <html>, which the
// tokens of globals.css read. Pure module: layout.tsx inlines THEME_SCRIPT, the hook lives in
// components/ui/ThemeToggle.tsx.

export type Theme = "light" | "dark";
export const THEME_PARAM = "theme";
export const THEME_STORAGE_KEY = "atlas.theme";

export const isTheme = (v: unknown): v is Theme => v === "light" || v === "dark";

/** Run before the first paint, so a dark page never flashes light: URL first, then the stored choice. */
export const THEME_SCRIPT = `(function(){try{var t=new URLSearchParams(location.search).get(${JSON.stringify(THEME_PARAM)});if(t!=="dark"&&t!=="light")t=localStorage.getItem(${JSON.stringify(THEME_STORAGE_KEY)});if(t==="dark")document.documentElement.setAttribute("data-theme","dark")}catch(e){}})()`;
