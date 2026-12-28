/** What everyone reads in the place of someone who closed their account. */
export const CLOSED_NAME = "Closed account";

// Nobody can ever own an address that ends in .invalid.
const CLOSED_DOMAIN = "@account.invalid";

/** Every account needs an address of its own. The one it had is free for a new account. */
export const closedAddress = (userId: string) => `closed-${userId}${CLOSED_DOMAIN}`;

export const isClosedAddress = (email: string) => email.endsWith(CLOSED_DOMAIN);

/** For the marketplace's team, who would write to it. */
export function hideClosedAddress<Person extends { email: string }>(person: Person): Person {
  return isClosedAddress(person.email) ? { ...person, email: "" } : person;
}
