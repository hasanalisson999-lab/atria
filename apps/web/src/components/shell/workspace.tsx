"use client";

import { createContext, use } from "react";
import type { Workspace } from "@/lib/server/workspace";

const EMPTY: Workspace = { brands: [] };
const Context = createContext<Promise<Workspace> | null>(null);

/** Hands the sidebar and top bar one streamed read of the followed brands. */
export function WorkspaceProvider({ workspace, children }: { workspace: Promise<Workspace>; children: React.ReactNode }) {
  return <Context value={workspace}>{children}</Context>;
}

/** Suspends until the lists arrive, so wrap the caller in Suspense. */
export function useWorkspace(): Workspace {
  const promise = use(Context);
  return promise ? use(promise) : EMPTY;
}
