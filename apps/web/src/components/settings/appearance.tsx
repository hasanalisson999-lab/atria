"use client";
import { ThemeToggle } from "@/components/shell/theme-toggle";
export function Appearance() {
  return <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-semibold">Color mode</p><p className="mt-1 text-xs text-muted-foreground">Choose light, dark or follow your device.</p></div><ThemeToggle className="w-32" /></div>;
}
