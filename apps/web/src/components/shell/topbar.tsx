"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/brand/logo";
import { Menu, Search } from "@/components/icons";
import { useSettingsModal } from "@/components/settings/settings-modal";
import { openSearch } from "@/components/shell/open-search";
import { SidebarNav } from "@/components/shell/sidebar";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";

const GOTO: Record<string, string> = { d: "/discover", b: "/brands", o: "/boards", t: "/tracking", l: "/lab", s: "/settings" };
const ROUND = "grid size-10 shrink-0 place-items-center rounded-full outline-none transition-colors hover:bg-foreground/[0.07] focus-visible:ring-2 focus-visible:ring-ring";

/** Phones and tablets only: on a desktop the page starts at the very top. Also owns "g" then d, b, t, o, l or s. */
export function Topbar() {
  const router = useRouter();
  const { openSettings } = useSettingsModal();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let gAt = 0;
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (e.metaKey || e.ctrlKey || e.altKey || (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)))) return;
      if (e.key === "g") {
        gAt = Date.now();
        return;
      }
      const dest = GOTO[e.key];
      if (dest && Date.now() - gAt < 900) {
        gAt = 0;
        if (dest === "/settings") openSettings();
        else router.push(dest);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [router, openSettings]);

  return (
    <header className="ui-topbar sticky top-0 z-30 flex h-(--bar-h) items-center justify-between border-b bg-shell px-2 sm:px-4 lg:hidden">
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <button className={ROUND} aria-label="Open navigation">
            <Menu className="size-5" />
          </button>
        </SheetTrigger>
        <SheetContent side="left" className="flex w-72 flex-col gap-0 bg-shell p-0">
          <SheetHeader className="h-20 justify-center px-6 py-0">
            <SheetTitle asChild>
              <Link href="/discover" onClick={() => setOpen(false)}>
                <Logo />
              </Link>
            </SheetTitle>
          </SheetHeader>
          <SidebarNav idPrefix="mobile" onNavigate={() => setOpen(false)} />
        </SheetContent>
      </Sheet>
      <Link href="/discover" aria-label="Atria">
        <Logo collapsed />
      </Link>
      <button type="button" onClick={openSearch} className={ROUND} aria-label="Search">
        <Search className="size-5" />
      </button>
    </header>
  );
}
