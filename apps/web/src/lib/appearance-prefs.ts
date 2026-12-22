"use client";

import { useSyncExternalStore } from "react";

export type TableDensity = "default" | "compact";

export interface AppearancePrefs {
  accent: string;
  transparentSidebar: boolean;
  density: TableDensity;
  customLogo: string | null;
}

export const DEFAULT_APPEARANCE: AppearancePrefs = {
  accent: "#2563EB",
  transparentSidebar: false,
  density: "default",
  customLogo: null,
};

export const BRAND_COLOR_PRESETS = [
  { name: "Obsidian", hex: "#111827" },
  { name: "Violet", hex: "#7C3AED" },
  { name: "Indigo", hex: "#4F46E5" },
  { name: "Royal Blue", hex: "#2563EB" },
  { name: "Sky", hex: "#0EA5E9" },
  { name: "Teal", hex: "#0D9488" },
  { name: "Emerald", hex: "#16A34A" },
] as const;

const STORAGE_KEY = "atria:appearance";
const EVENT_NAME = "atria:appearance-change";

let cachedRaw: string | null = null;
let cachedParsed: AppearancePrefs = DEFAULT_APPEARANCE;

export function isValidHexColor(hex: string): boolean {
  return /^#[0-9a-fA-F]{6}$/.test(hex.trim());
}

export function readAppearancePrefs(): AppearancePrefs {
  if (typeof window === "undefined") return DEFAULT_APPEARANCE;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw === cachedRaw) return cachedParsed;
    cachedRaw = raw;
    if (!raw) {
      cachedParsed = DEFAULT_APPEARANCE;
      return cachedParsed;
    }
    const parsed = JSON.parse(raw) as Partial<AppearancePrefs>;
    cachedParsed = {
      accent: typeof parsed.accent === "string" && isValidHexColor(parsed.accent) ? parsed.accent.toUpperCase() : DEFAULT_APPEARANCE.accent,
      transparentSidebar: Boolean(parsed.transparentSidebar),
      density: parsed.density === "compact" ? "compact" : "default",
      customLogo: typeof parsed.customLogo === "string" && parsed.customLogo.startsWith("data:image/") ? parsed.customLogo : null,
    };
    return cachedParsed;
  } catch {
    return DEFAULT_APPEARANCE;
  }
}

export function applyAppearancePrefs(prefs: AppearancePrefs) {
  if (typeof document === "undefined") return;
  const root = document.documentElement;
  if (isValidHexColor(prefs.accent)) {
    root.style.setProperty("--brand-accent", prefs.accent);
  }
  if (prefs.transparentSidebar) {
    root.setAttribute("data-sidebar-transparent", "true");
  } else {
    root.removeAttribute("data-sidebar-transparent");
  }
  root.setAttribute("data-density", prefs.density);
}

export function saveAppearancePrefs(next: AppearancePrefs) {
  if (typeof window === "undefined") return;
  const normalized: AppearancePrefs = {
    accent: isValidHexColor(next.accent) ? next.accent.toUpperCase() : DEFAULT_APPEARANCE.accent,
    transparentSidebar: Boolean(next.transparentSidebar),
    density: next.density === "compact" ? "compact" : "default",
    customLogo: next.customLogo && next.customLogo.startsWith("data:image/") ? next.customLogo : null,
  };
  try {
    const raw = JSON.stringify(normalized);
    window.localStorage.setItem(STORAGE_KEY, raw);
    cachedRaw = raw;
    cachedParsed = normalized;
  } catch {
    // Ignore storage quota errors cleanly
  }
  applyAppearancePrefs(normalized);
  window.dispatchEvent(new Event(EVENT_NAME));
}

function subscribe(cb: () => void) {
  if (typeof window === "undefined") return () => {};
  const onStorage = (e: StorageEvent) => {
    if (!e.key || e.key === STORAGE_KEY) cb();
  };
  window.addEventListener(EVENT_NAME, cb);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(EVENT_NAME, cb);
    window.removeEventListener("storage", onStorage);
  };
}

export function useAppearancePrefs(): AppearancePrefs {
  return useSyncExternalStore(subscribe, readAppearancePrefs, () => DEFAULT_APPEARANCE);
}
