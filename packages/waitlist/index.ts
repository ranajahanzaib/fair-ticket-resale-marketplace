export const OFFER_DURATION_MS = 15 * 60 * 1000;
export function firstEligible<T extends { sequence: number; status: string }>(
  entries: T[],
): T | undefined {
  return entries
    .filter((entry) => entry.status === "waiting")
    .sort((a, b) => a.sequence - b.sequence)[0];
}
