import { apiRequest } from "./api";

/** Where an order goes. Older orders can miss some of it. */
export type DeliveryAddress = Partial<Record<"line1" | "line2" | "city" | "state" | "postalCode" | "country" | "phone", string | null>>;

export type Address = {
  id: string;
  label: string;
  line1: string;
  line2: string | null;
  city: string;
  state: string | null;
  country: string;
  postalCode: string | null;
  phone: string | null;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
};

export type AddressInput = {
  label: string;
  line1: string;
  line2?: string;
  city: string;
  state?: string;
  country: string;
  postalCode?: string;
  phone?: string;
  isDefault?: boolean;
};

/** An address the way it goes on a parcel, without the parts that nobody filled in. */
export function addressLines({ city, country, line1, line2, postalCode, state }: DeliveryAddress) {
  const place = [city, state, postalCode].filter((part) => part?.trim()).join(", ");

  return [line1, line2, place, country].flatMap((line) => line?.trim() || []);
}

export function getAddresses(accessToken: string) {
  return apiRequest<Address[]>("/users/addresses", {
    token: accessToken
  });
}

export function createAddress(accessToken: string, input: AddressInput) {
  return apiRequest<Address>("/users/addresses", {
    method: "POST",
    token: accessToken,
    body: JSON.stringify(input)
  });
}

export function updateAddress(accessToken: string, addressId: string, input: AddressInput) {
  return apiRequest<Address>(`/users/addresses/${addressId}`, {
    method: "PUT",
    token: accessToken,
    body: JSON.stringify(input)
  });
}

/** Orders that were already placed keep the address. */
export function deleteAddress(accessToken: string, addressId: string) {
  return apiRequest<void>(`/users/addresses/${addressId}`, {
    method: "DELETE",
    token: accessToken
  });
}

export function setDefaultAddress(accessToken: string, addressId: string) {
  return apiRequest<Address>(`/users/addresses/${addressId}/default`, {
    method: "PATCH",
    token: accessToken
  });
}
