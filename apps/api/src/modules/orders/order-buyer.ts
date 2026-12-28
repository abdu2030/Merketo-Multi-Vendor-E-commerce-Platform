/** An order of someone with an account, or of whoever has the link from its emails. */
export type Theirs = { id: string; buyerId: string } | { linkKey: string };

export const contactSelect = { contactName: true, contactEmail: true } as const;

/** Who bought it: an account, or a visitor who only left a name and an email address. */
export function buyerOf<Buyer>({ buyer, contactEmail, contactName }: {
  buyer: Buyer | null;
  contactEmail: string | null;
  contactName: string | null;
}) {
  return buyer ?? { id: null, fullName: contactName ?? "", email: contactEmail ?? "", phone: null };
}
