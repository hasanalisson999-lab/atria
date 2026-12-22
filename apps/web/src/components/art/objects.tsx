/**
 * Flat illustrated objects, drawn for Atria on a 120px grid: solid colours from the palette, one darker shade for form,
 * ink for detail. Decorative, so they are hidden from screen readers.
 */
import { cn } from "@/lib/utils";

const INK = "#1f1e1c", PAPER = "#f6f3ee", STONE = "#d6cec5", STONE_D = "#b9afa4";
const PINK = "#e27fb0", PINK_D = "#c9649a", YELLOW = "#f1bb3e", YELLOW_D = "#d99f22", RED = "#dd5632", RED_D = "#b9421f";
const BLUE = "#3c84cd", BLUE_D = "#2a68aa", GREEN = "#2f9259", GREEN_D = "#1f7243";

const ART = {
  /** Magnifying glass over a patterned lens. */
  lens: (
    <>
      <path d="m76 73 27 27a6.500 6.500 0 0 1-9.200 9.200L67 82Z" fill={INK} />
      <path d="m82 79 21 21a6.500 6.500 0 0 1-4.600 11.100L76 86Z" fill={RED} />
      <circle cx="50" cy="50" r="38" fill={INK} />
      <circle cx="50" cy="50" r="30" fill={BLUE} />
      <path d="M50 20a30 30 0 0 1 0 60Z" fill={BLUE_D} />
      <path d="M29 46c3-9 9-15 18-17" fill="none" stroke={PAPER} strokeWidth="5" strokeLinecap="round" />
      <path d="m56 40 3.500 9.500L69 53l-9.500 3.500L56 66l-3.500-9.500L43 53l9.500-3.500Z" fill={YELLOW} />
    </>
  ),
  /** Corner shop. */
  shop: (
    <>
      <path d="M20 46h80v62H20Z" fill={PAPER} />
      <path d="M84 46h16v62H84Z" fill={STONE} />
      <path d="M58 62h26v46H58Z" fill={INK} />
      <path d="M62 66h18v24H62Z" fill={BLUE} />
      <circle cx="79" cy="97" r="2" fill={YELLOW} />
      <path d="M28 62h23v26H28Z" fill={YELLOW} stroke={INK} strokeWidth="3" />
      <path d="M39.500 62v26M28 75h23" stroke={INK} strokeWidth="2.500" />
      <path d="M22 18h76l10 28H12Z" fill={RED} />
      <path d="M37.200 18h15.200L50.400 46H31.200ZM67.600 18h15.200l6 28H69.600Z" fill={PAPER} />
      <path d="M12 46h19.200a9.600 9.600 0 0 1-19.200 0ZM50.400 46h19.200a9.600 9.600 0 0 1-19.200 0ZM88.800 46H108a9.600 9.600 0 0 1-19.200 0Z" fill={RED_D} />
      <path d="M31.200 46h19.200a9.600 9.600 0 0 1-19.200 0ZM69.600 46h19.200a9.600 9.600 0 0 1-19.200 0Z" fill={STONE} />
      <path d="M14 106h92v5H14Z" fill={INK} />
    </>
  ),
  /** Binoculars, seen from the front. */
  binoculars: (
    <>
      <path d="M28 22h20v14H28ZM72 22h20v14H72Z" fill={INK} />
      <path d="M26 34h24l6 44H12Z" fill={GREEN} />
      <path d="M70 34h24l14 44H64Z" fill={GREEN} />
      <path d="M40 34h10l6 44H42ZM84 34h10l14 44H94Z" fill={GREEN_D} />
      <path d="M50 42h20v22H50Z" fill={INK} />
      <path d="M55 36h10v12H55Z" fill={YELLOW} />
      <circle cx="33" cy="82" r="24" fill={INK} />
      <circle cx="87" cy="82" r="24" fill={INK} />
      <circle cx="33" cy="82" r="16.500" fill={BLUE} />
      <circle cx="87" cy="82" r="16.500" fill={BLUE} />
      <path d="M33 65.500a16.500 16.500 0 0 1 0 33ZM87 65.500a16.500 16.500 0 0 1 0 33Z" fill={BLUE_D} />
      <path d="M22 80a11 11 0 0 1 8-8M76 80a11 11 0 0 1 8-8" fill="none" stroke={PAPER} strokeWidth="3.500" strokeLinecap="round" />
    </>
  ),
  /** Box of saved cuttings. */
  crate: (
    <>
      <path d="M24 26h62v40H24Z" fill={GREEN} />
      <path d="M30 32h62v40H30Z" fill={PINK} />
      <path d="M27 20h16v8H27Z" fill={GREEN_D} />
      <path d="M52 26h16v8H52Z" fill={PINK_D} />
      <path d="M34 40h62v34H34Z" fill={YELLOW} />
      <path d="M76 34h16v8H76Z" fill={YELLOW_D} />
      <path d="M40 48h30M40 54h20" stroke={INK} strokeWidth="2.500" strokeLinecap="round" />
      <path d="M12 58h88v50H12Z" fill={PAPER} />
      <path d="M100 58l10-10v50l-10 10Z" fill={STONE_D} />
      <path d="M12 58h88v7H12Z" fill={STONE} />
      <path d="M42 78h28a5 5 0 0 1 0 10H42a5 5 0 0 1 0-10Z" fill={INK} />
    </>
  ),
  /** Flask mid-experiment. */
  flask: (
    <>
      <path d="M50 26h20v26l25 44a9 9 0 0 1-8 14H33a9 9 0 0 1-8-14l25-44Z" fill={PAPER} />
      <path d="M60 26h10v26l25 44a9 9 0 0 1-8 14H60Z" fill={STONE} />
      <path d="M38.600 72h42.800L95 96a9 9 0 0 1-8 14H33a9 9 0 0 1-8-14Z" fill={GREEN} />
      <path d="M60 72h21.400L95 96a9 9 0 0 1-8 14H60Z" fill={GREEN_D} />
      <path d="M45 19h30a3.500 3.500 0 0 1 0 8H45a3.500 3.500 0 0 1 0-8Z" fill={INK} />
      <circle cx="46" cy="92" r="6" fill={YELLOW} />
      <circle cx="68" cy="86" r="4.500" fill={PAPER} />
      <circle cx="76" cy="99" r="3" fill={YELLOW} />
      <circle cx="58" cy="100" r="2.500" fill={PAPER} />
      <circle cx="66" cy="8" r="4.500" fill={GREEN} />
      <circle cx="55" cy="12" r="2.800" fill={INK} />
    </>
  ),
  /** Running shoe. */
  shoe: (
    <>
      <path d="M12 42c6 5 13 6 20 1l6-6c8 14 20 24 38 29 14 4 30 5 32 19v7H10Z" fill={RED} />
      <path d="M12 42c6 5 13 6 20 1l6-6 7 10c-6 15-20 22-34 22Z" fill={RED_D} />
      <path d="M78 67c13 3 28 5 30 18H84c-6-4-8-11-6-18Z" fill={YELLOW} />
      <path d="m46 60 10-9M55 67l10-9.500M65 72l9-9" stroke={PAPER} strokeWidth="4.500" strokeLinecap="round" />
      <path d="M22 78c14 2 26-2 34-12 4 9 14 14 26 13-14 7-42 8-60-1Z" fill={PAPER} />
      <path d="M8 86h102a6 6 0 0 1 0 14H16a8 8 0 0 1-8-8Z" fill={PAPER} />
      <path d="M8 94h105a7 7 0 0 1-3 6H16a8 8 0 0 1-8-6Z" fill={INK} />
    </>
  ),
  /** Clapperboard. */
  clapper: (
    <>
      <path d="M14 50h92v56H14Z" fill={INK} />
      <path d="M14 50h92v14H14Z" fill={PAPER} />
      <path d="m24 50 10 14h14L38 50ZM52 50l10 14h14L66 50ZM80 50l10 14h14L94 50Z" fill={INK} />
      <path d="m10 38 86-25 4 13.500L14 51.500Z" fill={PAPER} />
      <path d="m19 35.400 13.500 10.700 13.400-3.900L32.400 31.500ZM46 27.500l13.400 10.800 13.500-4L59.400 23.700ZM72.800 19.800l13.500 10.700 13.700-4-1.700-5.700-12-4.900Z" fill={INK} />
      <path d="M24 74h34M24 84h22M24 94h28" stroke={STONE} strokeWidth="3" strokeLinecap="round" />
      <path d="M74 74v22l18-11Z" fill={YELLOW} />
    </>
  ),
  /** Megaphone. */
  megaphone: (
    <>
      <path d="M36 70h18l8 34a4 4 0 0 1-4 5H48a4 4 0 0 1-4-3Z" fill={INK} />
      <path d="M26 42h26v32H26a14 14 0 0 1-14-14v-4a14 14 0 0 1 14-14Z" fill={PAPER} />
      <path d="M12 58h40v16H26a14 14 0 0 1-14-14Z" fill={STONE} />
      <path d="M52 42 92 20v76L52 74Z" fill={PINK} />
      <path d="M52 58h40v38L52 74Z" fill={PINK_D} />
      <path d="M90 16h8a3 3 0 0 1 3 3v78a3 3 0 0 1-3 3h-8Z" fill={INK} />
      <path d="M108 44v28" stroke={YELLOW} strokeWidth="6" strokeLinecap="round" />
    </>
  ),
  /** Pocket calculator. */
  calculator: (
    <>
      <path d="M28 10h64a6 6 0 0 1 6 6v88a6 6 0 0 1-6 6H28a6 6 0 0 1-6-6V16a6 6 0 0 1 6-6Z" fill={BLUE} />
      <path d="M86 10h6a6 6 0 0 1 6 6v88a6 6 0 0 1-6 6h-6Z" fill={BLUE_D} />
      <path d="M31 20h52v24H31Z" fill={INK} />
      <path d="M58 38V26M66 38V30M74 38V25" stroke={YELLOW} strokeWidth="4" />
      {[0, 1, 2].map((r) => [0, 1, 2].map((c) => <path key={`${r}${c}`} d={`M${31 + c * 19} ${54 + r * 17}h14v11h-14Z`} fill={r === 2 && c === 2 ? RED : c === 2 ? YELLOW : PAPER} />))}
    </>
  ),
  /** Puzzle cube. */
  cube: (
    <>
      <path d="m60 10 46 25v50l-46 25-46-25V35Z" fill={INK} />
      <path d="m60 14 13 7-13 7-13-7ZM43.500 23l13 7-13 7-13-7ZM76.500 23l13 7-13 7-13-7ZM60 32l13 7-13 7-13-7ZM27 32l13 7-13 7-13-7Z" fill={YELLOW} transform="translate(0 1)" />
      <path d="M93 33l12 6.500L93 46l-13-7Z" fill={PINK} />
      <path d="M17 41l12 6.500V61L17 54.500ZM32 49l12 6.500V69L32 62.500ZM47 57l11 6v13.500l-11-6Z" fill={RED} />
      <path d="M17 58l12 6.500V78L17 71.500ZM32 66l12 6.500V86L32 79.500Z" fill={PAPER} />
      <path d="M47 74l11 6v13.500l-11-6ZM17 75l12 6.500V95L17 84Z" fill={GREEN} />
      <path d="M32 83l12 6.500V103l-12-6.500Z" fill={RED} />
      <path d="M47 91l11 6v11l-11-6Z" fill={PAPER} />
      <path d="M62 63l11-6v13.500l-11 6ZM76 55.500 88 49v13.500L76 69ZM91 47.500l12-6.500v13.500L91 61Z" fill={BLUE} />
      <path d="M62 80l11-6v13.500l-11 6ZM91 64.500l12-6.500v13.500L91 78Z" fill={YELLOW} />
      <path d="M76 72.500 88 66v13.500L76 86ZM62 97l11-6v11l-11 6Z" fill={GREEN} />
      <path d="M76 89.500 88 83v11l-12 6.500ZM91 81.500l12-6.500v9L91 92.500Z" fill={BLUE} />
    </>
  ),
  /** Pile of reference books. */
  books: (
    <>
      <path d="M16 84h84a4 4 0 0 1 4 4v14a4 4 0 0 1-4 4H16a11 11 0 0 1 0-22Z" fill={BLUE} />
      <path d="M18 89h86v12H18a6 6 0 0 1 0-12Z" fill={PAPER} />
      <path d="M26 60h78a11 11 0 0 1 0 22H26a4 4 0 0 1-4-4V64a4 4 0 0 1 4-4Z" fill={RED} />
      <path d="M22 65h80a6 6 0 0 1 0 12H22Z" fill={PAPER} />
      <path d="m14 40 82-12a4 4 0 0 1 4.500 3.400l2 14a4 4 0 0 1-3.400 4.500L17 62A11 11 0 0 1 14 40Z" fill={YELLOW} />
      <path d="m15.500 45 86-12.500 1.700 11.800L17.200 57a6 6 0 0 1-1.700-12Z" fill={PAPER} />
      <path d="M22 93h70M34 70.500h60" stroke={STONE_D} strokeWidth="2" />
      <path d="M52 22a6 6 0 0 1 10-4 6 6 0 0 1 10 4c0 6-10 11-10 11S52 28 52 22Z" fill={PINK} transform="rotate(-8 62 24)" />
    </>
  ),
  /** Coffee. */
  mug: (
    <>
      <path d="M84 46h8a18 18 0 0 1 0 36h-8Z" fill="none" stroke={YELLOW_D} strokeWidth="9" />
      <path d="M18 38h70v44a22 22 0 0 1-22 22H40a22 22 0 0 1-22-22Z" fill={YELLOW} />
      <path d="M72 38h16v44a22 22 0 0 1-22 22h-8c8-4 14-12 14-22Z" fill={YELLOW_D} />
      <ellipse cx="53" cy="38" rx="35" ry="8" fill={PAPER} />
      <ellipse cx="53" cy="39.500" rx="29" ry="5.500" fill={INK} />
      <circle cx="40" cy="66" r="3.500" fill={INK} />
      <circle cx="62" cy="66" r="3.500" fill={INK} />
      <path d="M44 76c4 5 10 5 14 0" fill="none" stroke={INK} strokeWidth="3.500" strokeLinecap="round" />
      <path d="M42 24c-4-5 4-8 0-14M60 24c-4-5 4-8 0-14" fill="none" stroke={STONE_D} strokeWidth="4" strokeLinecap="round" />
    </>
  ),
  /** Cut diamond. */
  gem: (
    <>
      <path d="M32 24h56l20 26-48 52L12 50Z" fill={BLUE} />
      <path d="M60 24h28l20 26-48 52Z" fill={BLUE_D} />
      <path d="M42 50h36L60 102Z" fill="#6aa6e2" />
      <path d="m32 24 10 26L60 24l18 26 10-26M12 50h96" fill="none" stroke={PAPER} strokeWidth="3" strokeLinejoin="round" />
    </>
  ),
  /** Heart. */
  heart: (
    <>
      <path d="M60 104S12 74 12 44a25 25 0 0 1 48-10 25 25 0 0 1 48 10c0 30-48 60-48 60Z" fill={PINK} />
      <path d="M60 34a25 25 0 0 1 48 10c0 30-48 60-48 60Z" fill={PINK_D} />
    </>
  ),
  /** Eight-point asterisk. */
  asterisk: <path d="M60 14v92M14 60h92M27.500 27.500l65 65M92.500 27.500l-65 65" fill="none" stroke={YELLOW} strokeWidth="9" />,
  /** Line cloud. */
  cloud: <path d="M34 88a20 20 0 0 1-2-40 28 28 0 0 1 54-6 23 23 0 0 1 2 46Z" fill="none" stroke="currentColor" strokeWidth="4" strokeLinejoin="round" />,
} as const;

export type ArtName = keyof typeof ART;

export function Art({ name, className, style }: { name: ArtName; className?: string; style?: React.CSSProperties }) {
  return (
    <svg viewBox="0 0 120 120" aria-hidden className={cn("size-24 shrink-0 overflow-visible", className)} style={style}>
      {ART[name]}
    </svg>
  );
}
