export interface TicketProvider {
  readonly name: string;
  initiate(reference: string): {
    reference: string;
    status: "awaiting_confirmation";
  };
}
export const syntheticTickets: TicketProvider = {
  name: "synthetic",
  initiate(reference) {
    if (!reference) throw new Error("A verified ticket reference is required");
    return { reference, status: "awaiting_confirmation" };
  },
};
