export function legLabel(side?: string): string {
  if (side === "yes") return "UP";
  if (side === "no") return "DOWN";
  return "ARB";
}
