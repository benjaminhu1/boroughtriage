/**
 * SYNTHETIC DATA. Fictional properties reused from the BoroughLedger demo for
 * consistency. No real addresses, owners or residents.
 */
import type { Property } from "../types/index.js";

export const PROPERTIES: Property[] = [
  { id: "lenox-court", name: "Lenox Court", borough: "Manhattan", units: 48 },
  { id: "riverside-house", name: "Riverside House", borough: "Manhattan", units: 36 },
  { id: "hamilton-terrace", name: "Hamilton Terrace", borough: "Manhattan", units: 24 },
  { id: "parkview-commons", name: "Parkview Commons", borough: "Bronx", units: 60 },
  { id: "astoria-gardens", name: "Astoria Gardens", borough: "Queens", units: 42 },
  { id: "hudson-heights", name: "Hudson Heights Residence", borough: "Manhattan", units: 30 },
];

const byId = new Map(PROPERTIES.map((p) => [p.id, p]));

export function propertyName(id: string): string {
  return byId.get(id)?.name ?? "Unknown property";
}
