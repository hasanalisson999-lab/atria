"use client";

import { ArrowRight } from "@/components/icons";
import { Button } from "@/components/ui/button";
import { useSearchParams } from "next/navigation";
import { useState } from "react";

export function LoginForm() {
  const params = useSearchParams();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setPending(true);
        setError(null);
        const r = await fetch("/api/auth", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
        if (r.ok) {
          const next = params.get("next");
          window.location.href = next && next.startsWith("/") && !next.startsWith("//") ? next : "/discover";
        } else {
          setPending(false);
          setError("That password didn't work.");
        }
      }}
      className="flex flex-col gap-3"
    >
      <input
        type="password"
        autoFocus
        autoComplete="current-password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
        placeholder="Password"
        aria-label="Password"
        className="h-11 rounded-full border border-foreground/32 bg-transparent px-5 text-base outline-none transition-colors placeholder:text-muted-foreground hover:border-foreground/60 focus:border-foreground focus:bg-card"
      />
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button type="submit" variant="primary" size="lg" disabled={!password} loading={pending} iconEnd={<ArrowRight />}>
        Open Atria
      </Button>
    </form>
  );
}
