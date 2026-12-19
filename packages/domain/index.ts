export const transitions: Record<string, readonly string[]> = {
  awaiting_transfer: ["awaiting_confirmation", "disputed"],
  awaiting_confirmation: ["completed", "disputed"],
  disputed: ["refunded"],
  completed: [],
  refunded: [],
};
export function canTransition(from: string, to: string) {
  return transitions[from]?.includes(to) ?? false;
}
