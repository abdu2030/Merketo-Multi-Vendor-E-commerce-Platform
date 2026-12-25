import type { CreateAddressInput } from "@/lib/addresses";
import { ApiError } from "@/lib/api";

/** Everything that someone can type at checkout. */
export type Details = {
  email: string;
  phone: string;
  fullName: string;
  /** What someone calls an address in their account. */
  label: string;
  /** A country's code. Empty until someone chooses another one than the shop already delivers to. */
  country: string;
  line1: string;
  line2: string;
  city: string;
  postalCode: string;
  state: string;
};

export type DetailName = keyof Details;
export type Problems = Partial<Record<DetailName, string>>;
export type DetailsForm = { change: (name: DetailName, value: string) => void; details: Details; problems: Problems };

export const emptyDetails: Details = {
  email: "",
  phone: "",
  fullName: "",
  label: "Home",
  country: "",
  line1: "",
  line2: "",
  city: "",
  postalCode: "",
  state: ""
};

/** The API checks all of this again and says it in the same words, so a message doesn't depend on who found the problem. */
const rules: Partial<Record<DetailName, [RegExp, string]>> = {
  email: [/^[^\s@]+@[^\s@]+\.[^\s@]+$/, "Enter a complete email address, such as you@example.com."],
  phone: [/^$|^(?=.{7,30}$)(?:[^\d\p{L}]*\d){7,15}[^\d\p{L}]*$/u, "Enter the whole phone number, with 7 to 15 digits and no letters."],
  fullName: [/^.{2,80}$/u, "Enter your full name, in 2 to 80 characters."],
  label: [/^.{2,40}$/u, "Enter a name for this address, in 2 to 40 characters."],
  country: [/./, "Choose a country from the list."],
  line1: [/^.{5,120}$/u, "Enter your address, in 5 to 120 characters."],
  city: [/^.{2,80}$/u, "Enter your city, in 2 to 80 characters."]
};

export function isRight(name: DetailName, value: string) {
  return rules[name]?.[0].test(value.trim()) ?? true;
}

const visitorOnly: DetailName[] = ["email", "fullName"];
const accountOnly: DetailName[] = ["label"];

export function findProblems(details: Details, isVisitor: boolean): Problems {
  const notAsked = isVisitor ? accountOnly : visitorOnly;

  return problemsWith(details, (Object.keys(rules) as DetailName[]).filter((name) => !notAsked.includes(name)));
}

export function problemsWith(details: Details, names: DetailName[]): Problems {
  return Object.fromEntries(names.flatMap((name) => (isRight(name, details[name]) ? [] : [[name, rules[name]?.[1]]])));
}

/** What the API found wrong with what someone typed. Empty when it's about something else. */
export function readProblems(error: unknown): Problems {
  const fields = error instanceof ApiError ? error.fields : [];

  return Object.fromEntries(fields.flatMap(({ field, messages }) => (field in emptyDetails && messages[0] ? [[field, messages[0]]] : [])));
}

/** The API wants the optional parts left out rather than empty. */
export function toAddressInput({ city, country, line1, line2, phone, postalCode, state }: Details): Omit<CreateAddressInput, "label"> {
  return {
    line1,
    line2: line2 || undefined,
    city,
    state: state || undefined,
    country,
    postalCode: postalCode || undefined,
    phone: phone || undefined
  };
}
