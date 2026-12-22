/**
 * The Atria icon family: solid shapes on a 24px grid, built from circles, squares and straight cuts.
 * Details are cut out of the shape, never drawn on top, so an icon is always one colour and stays crisp at 14px.
 * Names match lucide so any screen can swap imports; plain marks (arrows, chevrons, plus…) come from lucide.
 */
import { createLucideIcon, type LucideIcon } from "lucide-react";

type Node = Parameters<typeof createLucideIcon>[1][number];

/** `shapes` are filled; paths joined in one string cut holes in each other. `lines` are heavy strokes. */
function draw(name: string, shapes: string[], lines: string[] = [], weight = 2.2): LucideIcon {
  return createLucideIcon(name, [
    ...shapes.map((d, i): Node => ["path", { d, fill: "currentColor", stroke: "none", fillRule: "evenodd", key: `s${i}` }]),
    ...lines.map((d, i): Node => ["path", { d, strokeWidth: weight, key: `l${i}` }]),
  ]);
}

/** Circle, box and four-point star as path data. */
const c = (x: number, y: number, r: number) => `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
const b = (x: number, y: number, w: number, h: number, r = 0.8) =>
  `M${x + r} ${y}h${w - 2 * r}a${r} ${r} 0 0 1 ${r} ${r}v${h - 2 * r}a${r} ${r} 0 0 1 ${-r} ${r}h${2 * r - w}a${r} ${r} 0 0 1 ${-r} ${-r}v${2 * r - h}a${r} ${r} 0 0 1 ${r} ${-r}Z`;
const star = (x: number, y: number, r: number) => {
  const k = r * 0.14;
  return `M${x} ${y - r}Q${x + k} ${y - k} ${x + r} ${y}Q${x + k} ${y + k} ${x} ${y + r}Q${x - k} ${y + k} ${x - r} ${y}Q${x - k} ${y - k} ${x} ${y - r}Z`;
};
const DISC = c(12, 12, 9.5);
const CHECK = "M10.9 16.4 6.9 12.4l1.7-1.7 2.3 2.3 4.7-4.9 1.7 1.6Z";
/** Eight-lobed seal. */
const SEAL = Array.from({ length: 9 }, (_, i) => {
  const a = (i * Math.PI) / 4 - Math.PI / 8;
  const p = `${(12 + 8.7 * Math.cos(a)).toFixed(2)} ${(12 + 8.7 * Math.sin(a)).toFixed(2)}`;
  return i ? `A3.6 3.6 0 0 1 ${p}` : `M${p}`;
}).join("") + "Z";
const FOLDER = "M2.5 5a1 1 0 0 1 1-1H9l2.5 3h9a1 1 0 0 1 1 1v11.5a1 1 0 0 1-1 1h-17a1 1 0 0 1-1-1Z";

/* places */
export const Compass = draw("atria-compass", [DISC + "M17 7 14 14 7 17 10 10Z"]);
export const Store = draw("atria-store", ["M4.5 3h15l2 5.5a3.17 3.17 0 0 1-6.33 0 3.17 3.17 0 0 1-6.34 0 3.17 3.17 0 0 1-6.33 0Z", "M4 13.8h16V21H4ZM9.8 16v5h4.400v-5Z"]);
export const Radar = draw("atria-radar", [c(5.700, 18.300, 2.900), "M2.800 9.300A11.900 11.900 0 0 1 14.700 21.200h-3.200a8.700 8.700 0 0 0-8.700-8.700Z", "M2.800 2.800A18.400 18.400 0 0 1 21.200 21.200H18A15.200 15.200 0 0 0 2.800 6Z"]);
export const LayoutGrid = draw("atria-boards", [b(3, 3, 8, 11), b(13, 3, 8, 6), b(13, 11, 8, 10), b(3, 16, 8, 5)]);
export const FlaskConical = draw("atria-flask", ["M8 2.500h8v2.400h-1.300v4.400l5.700 9a2.400 2.400 0 0 1-2 3.700H5.600a2.400 2.400 0 0 1-2-3.700l5.700-9V4.900H8Z" + c(10.200, 17.200, 1.600) + c(14.200, 14.300, 1.200)]);
export const Settings2 = draw("atria-settings", ["M12 1.800 20.800 6.900v10.200L12 22.200 3.200 17.100V6.900Z" + c(12, 12, 3.500)]);
export const Folder = draw("atria-folder", [FOLDER]);
export const FolderInput = draw("atria-folder-in", [FOLDER + "M8 12.600h4V10l4.200 3.800L12 17.600V15H8Z"]);

/* search and filter */
export const Search = draw("atria-search", [], ["M10.500 3.700a6.800 6.800 0 1 1 0 13.600 6.800 6.800 0 0 1 0-13.600Z", "m15.600 15.600 5.200 5.200"], 2.4);
export const SearchX = draw("atria-search-x", [], ["M10.500 3.700a6.800 6.800 0 1 1 0 13.600 6.800 6.800 0 0 1 0-13.600Z", "m15.600 15.600 5.200 5.200", "m8.400 8.400 4.200 4.200M12.600 8.400l-4.200 4.200"]);
export const SlidersHorizontal = draw("atria-sliders", [c(15.500, 7, 3.300), c(8.500, 17, 3.300)], ["M3 7h18M3 17h18"]);
export const ListFilter = draw("atria-filter", [], ["M3.500 6.500h17M7 12h10M10.500 17.500h3"]);
export const ArrowDownWideNarrow = draw("atria-sort", [], ["M6.500 4.500v15M3 16l3.500 3.500L10 16", "M13 6h8M13 12h5.500M13 18h3"]);

/* media */
export const Film = draw("atria-reel", [b(3, 3, 18, 18, 1) + [5.3, 10.700, 16.100].map((y) => b(5, y, 2.400, 2.600, 0.2) + b(16.600, y, 2.400, 2.600, 0.2)).join("")]);
export const Clapperboard = draw("atria-clapper", [b(3, 10.500, 18, 10.500), "M2.500 6.300 6.800 5.200 8.200 8l-5 1.300ZM9 4.600l3.600-.9L14 6.500l-3.600.9ZM14.800 3.100l4.300-1.100.7 2.900-3.600.9Z"]);
export const Video = draw("atria-video", [b(2.500, 5.500, 13, 13, 1), "M17 10.500 21.500 7v10L17 13.500Z"]);
export const Image = draw("atria-image", [b(3, 3, 18, 18, 1) + c(15.700, 8.300, 1.900) + "M5.500 18 10 11.200l3 4.200 1.600-2.100 3.900 4.700Z"]);
export const ImageIcon = Image;
export const ImageOff = draw("atria-image-off", [b(3, 3, 18, 18, 1) + b(5.200, 5.200, 13.600, 13.600, 0.2)], ["m8.500 8.500 7 7M15.500 8.500l-7 7"]);
export const Images = draw("atria-images", ["M3 7.500h2.200v11.300h11.300V21H4a1 1 0 0 1-1-1Z", b(7, 3, 14, 14) + c(16.600, 7, 1.400) + "M9 14.800l3.300-5 2.300 3.100 1.200-1.500 3.200 3.400Z"]);
export const Play = draw("atria-play", ["M6.500 3.500 20.500 12l-14 8.500Z"]);
export const Pause = draw("atria-pause", [b(5.500, 4, 4.500, 16, 0.4), b(14, 4, 4.500, 16, 0.4)]);
export const Layers = draw("atria-layers", ["M12 2 22 7.500 12 13 2 7.500Z", "M4.800 10.500 12 14.500l7.200-4L22 12l-10 5.500L2 12Z", "M4.800 15 12 19l7.200-4 2.800 1.500L12 22 2 16.500Z"]);
export const Layers3 = Layers;

/* signals */
export const Sparkles = draw("atria-spark", [star(10, 13, 9), star(19, 5, 4)]);
export const WandSparkles = draw("atria-wand", ["M2.800 18.800 12.900 8.700l2.400 2.400L5.200 21.200Z", "m14.100 7.500 2.700-2.700 2.400 2.400-2.700 2.700Z", star(7, 6, 3.600), star(19.500, 16, 3)]);
export const Wand2 = WandSparkles;
export const Flame = draw("atria-flame", ["M12.500 1.800c.6 4.200 6.700 6.400 6.700 12.500a7.200 7.200 0 0 1-14.400 0c0-2.700 1.400-4.700 2.900-6 .2 1.600.9 2.600 1.900 3.100-.1-3.500.6-7.200 2.900-9.600ZM12 13.200c-1.700 1.300-2.500 2.500-2.500 3.700a2.500 2.500 0 0 0 5 0c0-1.200-.8-2.400-2.500-3.700Z"]);
export const Target = draw("atria-target", [DISC + c(12, 12, 7) + c(12, 12, 4.300)]);
export const Zap = draw("atria-bolt", ["M14 1.500 4 13.500h6.500L9.500 22.500 20 10h-7Z"]);
export const Lightbulb = draw("atria-bulb", ["M12 1.800a7.200 7.200 0 0 1 4.400 12.900c-.7.6-1.100 1.200-1.200 1.900H8.800c-.1-.7-.5-1.300-1.200-1.900A7.200 7.200 0 0 1 12 1.800Z", b(8.800, 18.200, 6.400, 1.700, 0.2), b(10, 21, 4, 1.500, 0.2)]);
export const BadgeCheck = draw("atria-verified", [SEAL + CHECK]);
export const ShieldCheck = draw("atria-shield", ["M12 1.800 20.200 5v6.500c0 5-3.200 8.700-8.200 10.700-5-2-8.200-5.700-8.200-10.700V5Z" + CHECK]);
export const Megaphone = draw("atria-megaphone", ["M2.500 9H8l10-5.500v17L8 15H2.500Z", "M5.500 16.800h3.800l1.200 4.700H6.700Z", "M19.800 9a3.500 3.500 0 0 1 0 6Z"]);
export const Activity = draw("atria-pulse", [], ["M2.500 12.500h4l3-8 5 15.500 3-7.500h4"]);

/* numbers */
export const ChartNoAxesCombined = draw("atria-growth", [b(3, 15, 4.500, 6, 0.4), b(9.750, 12.500, 4.500, 8.500, 0.4), b(16.500, 10, 4.500, 11, 0.4)], ["m3.500 9.500 6-5 4.500 3 6.500-4.500"]);
export const ChartColumn = draw("atria-columns", [b(3, 12, 4.500, 9, 0.4), b(9.750, 3, 4.500, 18, 0.4), b(16.500, 8, 4.500, 13, 0.4)]);
export const BarChart3 = ChartColumn;
export const ChartSpline = draw("atria-curve", ["M3 21v-6c4.500 0 4.500-8 9-8s5 2.500 9-4v18Z"]);
export const Clock = draw("atria-clock", [DISC + "M10.900 6.300h2.200v5.200l3.600 2.200-1.100 1.900-4.700-2.900Z"]);
export const Calendar = draw("atria-calendar", [b(3, 4.500, 18, 16.500, 1) + b(5.200, 10, 13.600, 8.800, 0.2), b(7, 2, 2.200, 2.500, 0.2), b(14.800, 2, 2.200, 2.500, 0.2), b(7, 12, 3.400, 3.400, 0.2)]);
export const Hash = draw("atria-hash", [], ["M9.500 4 7.500 20M16.500 4l-2 16M4.500 9h16M3.500 15h16"]);

/* people and words */
export const UsersRound = draw("atria-people", [c(9, 7.800, 4.200), "M1.300 20.500a7.700 7.700 0 0 1 15.400 0Z", "M15 4a4.200 4.200 0 0 1 0 7.600 6.500 6.500 0 0 0 0-7.600Z", "M18.900 20.500h3.800a7 7 0 0 0-5.200-6.700 9.700 9.700 0 0 1 1.400 6.700Z"]);
export const MessageSquare = draw("atria-chat", ["M3.500 3.500h17a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1H12L6.500 22v-4.500h-3a1 1 0 0 1-1-1v-12a1 1 0 0 1 1-1Z" + b(6.500, 7.300, 11, 1.900, 0.2) + b(6.500, 11.300, 7, 1.900, 0.2)]);
export const MessageCircle = draw("atria-bubble", ["M12 2.800a9.200 9.200 0 1 1-4.300 17.300L2.800 21.300l1.300-4.700A9.200 9.200 0 0 1 12 2.800Z" + c(8, 12, 1.300) + c(12, 12, 1.300) + c(16, 12, 1.300)]);
export const Quote = draw("atria-quote", ["M3 5.500h8v7c0 3.500-2 5.500-5.500 6v-2.800c1.500-.4 2.300-1.300 2.300-2.700H3Z", "M13 5.500h8v7c0 3.500-2 5.500-5.500 6v-2.800c1.500-.4 2.300-1.300 2.300-2.700H13Z"]);
export const TextQuote = draw("atria-text-quote", [], ["M4 6h16M10 12h10M10 18h7M4 12v6"]);
export const ScanText = draw("atria-scan-text", [], ["M3.500 8V3.500H8M16 3.500h4.500V8M20.500 16v4.500H16M8 20.500H3.500V16", "M8 9.500h8M8 14.500h5"]);
export const FileText = draw("atria-page", ["M5 2h8.500L20 8.500V21a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1Z" + b(7.500, 11.500, 9, 1.900, 0.2) + b(7.500, 15.700, 6, 1.900, 0.2)]);
export const Pencil = draw("atria-pencil", ["M2.800 21.200l1-5.200L14.600 5.200l4.200 4.200L8 20.200Z", "m16 3.800 1.600-1.600 4.200 4.200L20.200 8Z"]);
export const Languages = draw("atria-languages", [], ["M3.500 6h9M8 3.500V6M10.500 6c-.7 3.800-3 6.700-6.500 8.500M5.500 9c1 2.200 3 4 5.500 5", "m11.500 20 4.500-10 4.500 10M13.200 16.500h5.600"]);

/* things */
export const Tag = draw("atria-tag", ["M3 2.500h9.500l9.500 9.500-10 10-9.500-9.500V3a.5.5 0 0 1 .5-.5Z" + c(7.600, 7.600, 1.800)]);
export const Tags = Tag;
export const Package = draw("atria-box", ["M12 1.500 20.800 6.300 12 11.100 3.200 6.300Z", "M2.800 8.200 11 12.700v9.500l-8.200-4.600Z", "M21.200 8.200 13 12.700v9.500l8.200-4.600Z"]);
export const Palette = draw("atria-palette", ["M12 2.500c5.300 0 9.500 3.800 9.500 8.500 0 3.200-2.300 5-5.200 5h-1.800c-1.300 0-1.900 1.400-1.100 2.400.9 1.200.2 3.100-1.400 3.100a9.500 9.500 0 0 1 0-19Z" + c(7.300, 12, 1.500) + c(10, 7.300, 1.500) + c(15.500, 7.800, 1.500)]);
export const Bookmark = draw("atria-bookmark", ["M5 2.500h14V22l-7-5-7 5ZM7.200 4.700v13l4.800-3.400 4.800 3.400v-13Z"]);
export const BookmarkCheck = draw("atria-bookmark-check", ["M5 2.500h14V22l-7-5-7 5ZM10.900 13.400l6-6.200-1.600-1.600-4.400 4.600-2.100-2.100-1.700 1.600Z"]);
export const Globe = draw("atria-globe", [], [c(12, 12, 8.800), "M12 3.200c2.400 2.500 3.600 5.400 3.600 8.800s-1.200 6.300-3.600 8.800c-2.400-2.500-3.600-5.400-3.600-8.800S9.600 5.700 12 3.200Z", "M3.500 12h17"], 2);
export const Globe2 = Globe;
export const Link2 = draw("atria-link", [], ["M10 14.500a4 4 0 0 0 5.700 0l3.100-3.100a4 4 0 0 0-5.700-5.700L12 6.800", "M14 9.500a4 4 0 0 0-5.700 0l-3.100 3.100a4 4 0 0 0 5.700 5.700l1.100-1.100"]);
export const Eye = draw("atria-eye", ["M12 4.800c4.900 0 8.700 2.800 10.700 7.200-2 4.400-5.800 7.200-10.700 7.200S3.300 16.400 1.300 12C3.300 7.600 7.100 4.800 12 4.800Z" + c(12, 12, 4) + c(12, 12, 1.900)]);
export const EyeOff = draw("atria-eye-off", [], ["M10 5.700a10 10 0 0 1 2-.2c4.300 0 7.700 2.300 9.700 6.500a13 13 0 0 1-2.400 3.500M16.500 17.200c-1.300.8-2.900 1.300-4.500 1.300-4.300 0-7.700-2.300-9.700-6.500a12 12 0 0 1 4.600-5.200", "M3.500 3.500l17 17"]);
export const Copy = draw("atria-copy", [b(8, 8, 13.500, 13.500), "M3.300 2.500h11.900a.8.8 0 0 1 .8.8V6h-2.200V4.700H4.700v9.100H6V16H3.300a.8.8 0 0 1-.8-.8V3.300a.8.8 0 0 1 .8-.8Z"]);
export const Trash2 = draw("atria-trash", [b(3, 4.800, 18, 2.200, 0.2), b(8.500, 2, 7, 1.800, 0.2), "M5 9h14l-1 13H6ZM9 11.800v7.400h1.900v-7.400ZM13.100 11.800v7.400H15v-7.400Z"]);
export const Trash = Trash2;
export const Send = draw("atria-send", ["M22 2 2 9.300l7.500 3.300 6.700-4.800-4.800 6.700L14.700 22Z"]);
export const Lock = draw("atria-lock", [b(4, 10, 16, 12, 1) + c(12, 16, 1.900)], ["M7.500 10.500v-3a4.500 4.500 0 0 1 9 0v3"]);
export const Database = draw("atria-database", ["M4 5.300C4 3.400 7.600 2 12 2s8 1.400 8 3.300-3.600 3.300-8 3.300-8-1.400-8-3.300Z", "M4 8.300c1.700 1.500 4.700 2.300 8 2.300s6.300-.8 8-2.300v4.200c0 1.900-3.600 3.300-8 3.300s-8-1.400-8-3.300Z", "M4 15.500c1.700 1.500 4.700 2.300 8 2.300s6.300-.8 8-2.300v3.200c0 1.900-3.600 3.300-8 3.300s-8-1.400-8-3.300Z"]);
export const Cpu = draw("atria-chip", [b(5.500, 5.500, 13, 13) + b(9.300, 9.300, 5.400, 5.400, 0.2)], ["M9 2.500v3M15 2.500v3M9 18.500v3M15 18.500v3M2.500 9h3M2.500 15h3M18.500 9h3M18.500 15h3"], 2);
export const BrainCircuit = draw("atria-mind", [c(12, 12, 4), c(12, 3.500, 2), c(12, 20.500, 2), c(4.600, 7.700, 2), c(19.400, 7.700, 2), c(4.600, 16.300, 2), c(19.400, 16.300, 2)], ["M12 3.500v17M4.600 7.700l14.800 8.600M19.400 7.700 4.600 16.300"], 1.6);
export const Shapes = draw("atria-shapes", ["M12 1.800 17.200 10.500H6.800Z", c(7, 17.300, 4.500), b(13.500, 12.800, 8.500, 9, 0.4)]);
export const Monitor = draw("atria-monitor", [b(2.500, 3.500, 19, 13.500), b(7.500, 19, 9, 2, 0.2)]);
export const Sun = draw("atria-sun", [c(12, 12, 4.600)], ["M12 2.500v1.500M12 20v1.500M2.500 12h1.500M20 12h1.500M5.300 5.300l1 1M17.700 17.700l1 1M18.700 5.300l-1 1M6.300 17.700l-1 1"]);
export const Moon = draw("atria-moon", ["M21 14.600A9.300 9.300 0 1 1 9.400 3a7.600 7.600 0 0 0 11.600 11.600Z"]);
export const PanelLeft = draw("atria-panel", [b(3, 4, 18, 16, 1) + b(10.500, 6.200, 8.300, 11.600, 0.2)]);
export const Info = draw("atria-info", [DISC + c(12, 7.500, 1.400) + b(10.900, 10.500, 2.200, 7, 0.2)]);
export const InfoIcon = Info;
export const AlertCircle = draw("atria-alert", [DISC + b(10.900, 6.500, 2.200, 7, 0.2) + c(12, 16.500, 1.400)]);
export const AlertTriangle = draw("atria-warning", ["M12 2 23 21.500H1Z" + b(10.900, 9, 2.200, 6, 0.2) + c(12, 18, 1.300)]);
export const TriangleAlertIcon = AlertTriangle;
export const CheckCircle2 = draw("atria-done", [DISC + CHECK]);
export const CircleCheckIcon = CheckCircle2;
export const CheckSquare = draw("atria-check-box", [b(3, 3, 18, 18, 1) + CHECK]);

/* plain marks */
export {
  Apple,
  Armchair,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Brush,
  Check,
  CheckIcon,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronRightIcon,
  ChevronsLeft,
  ChevronsRight,
  ChevronsUpDown,
  CircleDashed,
  CornerDownLeft,
  Download,
  DownloadCloud,
  Dumbbell,
  Expand,
  ExternalLink,
  Footprints,
  Glasses,
  HeartPulse,
  Infinity,
  List,
  Loader,
  Loader2,
  Loader2Icon,
  LoaderCircle,
  Menu,
  Minus,
  MoreVertical,
  OctagonXIcon,
  PawPrint,
  PerfumeBottle,
  PillBottle,
  Pipette,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Scissors,
  Shirt,
  Shuffle,
  TextAlignStart,
  TrendingDown,
  TrendingUp,
  Undo2,
  Volume1,
  Volume2,
  VolumeX,
  X,
  XIcon,
} from "lucide-react";
export type { LucideIcon } from "lucide-react";
