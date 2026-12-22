import { useId } from "react";
import { cn } from "@/lib/utils";

/** Official Meta blue infinity mark. */
export function MetaLogo({ className }: { className?: string }) {
  const uid = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 36 24" className={cn("size-4 shrink-0", className)} role="img" aria-label="Meta">
      <defs>
        <linearGradient id={`meta-${uid}`} x1="0%" y1="50%" x2="100%" y2="50%">
          <stop offset="0%" stopColor="#0081FB" />
          <stop offset="55%" stopColor="#0064E0" />
          <stop offset="100%" stopColor="#0081FB" />
        </linearGradient>
      </defs>
      <path
        fill={`url(#meta-${uid})`}
        d="M25.6 3.2c-3.1 0-5.4 2.3-7.6 5.8-2.2-3.5-4.5-5.8-7.6-5.8C5.4 3.2 2 7.4 2 12.6c0 4.8 3 8.2 7.2 8.2 3.4 0 5.9-2.2 8.8-6.9 2.9 4.7 5.4 6.9 8.8 6.9 4.2 0 7.2-3.4 7.2-8.2 0-5.2-3.4-9.4-8.4-9.4ZM9.4 17.4c-2.2 0-3.9-1.9-3.9-4.8 0-3.2 1.9-6 4.8-6 2.1 0 3.9 1.7 6 5.3-2.3 3.7-4.4 5.5-6.9 5.5Zm17.2 0c-2.5 0-4.6-1.8-6.9-5.5 2.1-3.6 3.9-5.3 6-5.3 2.9 0 4.8 2.8 4.8 6 0 2.9-1.7 4.8-3.9 4.8Z"
      />
    </svg>
  );
}

/** Google Gemini spark; local transparent SVG, extracted from Google Gemini. */
export function GeminiLogo({ className }: { className?: string }) {
  return (
    // eslint-disable-next-line @next/next/no-img-element -- small local vector brand asset
    <img src="/gemini-mark.svg" alt="Google Gemini" className={cn("size-4 shrink-0 bg-transparent object-contain", className)} />
  );
}

/** Official Facebook blue roundel mark. */
export function FacebookLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-4 shrink-0", className)} role="img" aria-label="Facebook">
      <circle cx="12" cy="12" r="11" fill="#1877F2" />
      <path
        fill="#FFFFFF"
        d="M15.1 15.2l.48-3.1h-2.98v-2.02c0-.85.42-1.68 1.75-1.68h1.35V5.76S14.48 5.55 13.3 5.55c-2.45 0-4.05 1.48-4.05 4.17v2.38H6.53v3.1h2.72V22.7a10.9 10.9 0 0 0 3.35 0v-7.5h2.5Z"
      />
    </svg>
  );
}

/** Official Instagram gradient mark. */
export function InstagramLogo({ className }: { className?: string }) {
  const uid = useId().replace(/:/g, "");
  return (
    <svg viewBox="0 0 24 24" className={cn("size-4 shrink-0", className)} role="img" aria-label="Instagram">
      <defs>
        <radialGradient id={`ig-${uid}`} cx="30%" cy="107%" r="150%">
          <stop offset="0%" stopColor="#FDF497" />
          <stop offset="5%" stopColor="#FDF497" />
          <stop offset="45%" stopColor="#FD5949" />
          <stop offset="60%" stopColor="#D6249F" />
          <stop offset="90%" stopColor="#285AEB" />
        </radialGradient>
      </defs>
      <rect x="2" y="2" width="20" height="20" rx="5.5" fill={`url(#ig-${uid})`} />
      <rect x="6" y="6" width="12" height="12" rx="3.4" fill="none" stroke="#FFFFFF" strokeWidth="1.8" />
      <circle cx="12" cy="12" r="2.8" fill="none" stroke="#FFFFFF" strokeWidth="1.8" />
      <circle cx="15.7" cy="8.3" r="0.95" fill="#FFFFFF" />
    </svg>
  );
}

/** Official TikTok cyan/pink/ink musical note mark. */
export function TikTokLogo({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={cn("size-4 shrink-0", className)} role="img" aria-label="TikTok">
      <rect x="2" y="2" width="20" height="20" rx="5.5" fill="#111114" />
      <path
        fill="#25F4EE"
        d="M14.7 6.2c.6 1 1.6 1.7 2.8 1.9v2.1a5.4 5.4 0 0 1-2.8-.9v4.6a4.1 4.1 0 1 1-3.5-4.1v2.2a2 2 0 1 0 1.4 1.9V6.2h2.1Z"
        transform="translate(-0.55 -0.45)"
      />
      <path
        fill="#FE2C55"
        d="M14.7 6.2c.6 1 1.6 1.7 2.8 1.9v2.1a5.4 5.4 0 0 1-2.8-.9v4.6a4.1 4.1 0 1 1-3.5-4.1v2.2a2 2 0 1 0 1.4 1.9V6.2h2.1Z"
        transform="translate(0.55 0.45)"
      />
      <path
        fill="#FFFFFF"
        d="M14.7 6.2c.6 1 1.6 1.7 2.8 1.9v2.1a5.4 5.4 0 0 1-2.8-.9v4.6a4.1 4.1 0 1 1-3.5-4.1v2.2a2 2 0 1 0 1.4 1.9V6.2h2.1Z"
      />
    </svg>
  );
}

/** Clean Overview panel emblem. */
export function OverviewMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={cn("size-4 shrink-0", className)} fill="none" aria-hidden>
      <rect x="2.5" y="2.5" width="6.2" height="6.2" rx="1.6" fill="#3B82F6" />
      <rect x="11.3" y="2.5" width="6.2" height="6.2" rx="1.6" fill="#8B5CF6" />
      <rect x="2.5" y="11.3" width="6.2" height="6.2" rx="1.6" fill="#10B981" />
      <rect x="11.3" y="11.3" width="6.2" height="6.2" rx="1.6" fill="#F59E0B" />
    </svg>
  );
}
