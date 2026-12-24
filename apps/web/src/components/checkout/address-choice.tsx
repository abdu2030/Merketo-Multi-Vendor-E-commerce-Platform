import { type Address, addressLines } from "@/lib/addresses";

/** The addresses in someone's account, and a last choice to type another one. */
export function AddressChoice({ addresses, onSelect, selectedId }: { addresses: Address[]; onSelect: (addressId: string) => void; selectedId: string }) {
  return (
    <fieldset className="mt-4 grid gap-2.5">
      <legend className="sr-only">Choose an address</legend>
      {addresses.map((address) => (
        <Choice isSelected={selectedId === address.id} key={address.id} onSelect={() => onSelect(address.id)}>
          <span className="font-semibold">{address.label}</span>
          {address.isDefault ? <span className="text-muted">, your usual address</span> : null}
          <span className="block text-muted">{addressLines(address).join(", ")}</span>
          {address.phone ? <span className="block text-muted">{address.phone}</span> : null}
        </Choice>
      ))}
      <Choice isSelected={!selectedId} onSelect={() => onSelect("")}>
        <span className="font-semibold">Another address</span>
      </Choice>
    </fieldset>
  );
}

function Choice({ children, isSelected, onSelect }: { children: React.ReactNode; isSelected: boolean; onSelect: () => void }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded border border-edge px-4 py-3.5 has-[:checked]:border-2 has-[:checked]:border-green has-[:checked]:px-[15px] has-[:checked]:py-[13px]">
      <input checked={isSelected} className="tick mt-[3px]" name="address" onChange={onSelect} type="radio" />
      <span className="min-w-0 break-words">{children}</span>
    </label>
  );
}
