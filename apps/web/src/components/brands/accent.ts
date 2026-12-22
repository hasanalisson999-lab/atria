/** A stable, pleasant accent hue per brand, used for subtle tints on cards and the profile banner. */
export function brandAccent(name: string): string {
  let h = 2166136261;
  for (const c of name.toLowerCase()) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return `hsl(${(h >>> 0) % 360} 62% 58%)`;
}
