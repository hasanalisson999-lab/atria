import { Suspense } from "react";
import { Art } from "@/components/art/objects";
import { Logo } from "@/components/brand/logo";
import { LoginForm } from "./login-form";

export const metadata = { title: "Sign in" };

export default function LoginPage() {
  return (
    <main className="grid min-h-dvh bg-background lg:grid-cols-2">
      <div className="flex flex-col gap-16 p-6 sm:p-10">
        <Logo />
        <div className="stagger my-auto flex w-full max-w-sm flex-col gap-6">
          <h1 className="headline text-[44px] leading-[1.02]">
            Welcome <em>back</em>.
          </h1>
          <Suspense>
            <LoginForm />
          </Suspense>
        </div>
      </div>
      <div aria-hidden className="relative hidden overflow-hidden border-l lg:grid lg:grid-cols-2 lg:grid-rows-3">
        {(
          [
            ["pink", "shop"],
            ["yellow", "megaphone"],
            ["blue", "binoculars"],
            ["red", "clapper"],
            ["green", "crate"],
            ["stone", "flask"],
          ] as const
        ).map(([tone, art]) => (
          <div key={art} data-tone={tone} className="tone-fill grid place-items-center">
            <Art name={art} className="size-[38%] max-h-[60%]" />
          </div>
        ))}
      </div>
    </main>
  );
}
