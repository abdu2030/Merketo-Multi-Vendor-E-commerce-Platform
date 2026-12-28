import { Awning } from "@/components/ui/awning";
import { StallColor, stallColors } from "@/lib/named-stall";

const names: Record<StallColor, string> = { GREEN: "Green", TOMATO: "Red", COBALT: "Blue", MARIGOLD: "Yellow", SKY: "Sea blue" };

/** The colour that marks a stall's work across the shop. */
export function AwningField({ onChange, value }: { onChange: (color: StallColor) => void; value: StallColor }) {
  return (
    <fieldset>
      <legend className="text-sm font-medium">Colour of your awning</legend>
      <p className="mt-1 text-sm text-muted">It hangs over your stall’s page and your parcels, and next to your name on every product.</p>
      <div className="mt-2.5 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {stallColors.map((color) => (
          <label className="photo-choice" key={color}>
            <input checked={value === color} className="sr-only" name="awningColor" onChange={() => onChange(color)} type="radio" value={color} />
            <span className="block overflow-hidden border border-t-0 border-line">
              <Awning color={color} />
              <span className="block px-2 pb-2 pt-1.5 text-center text-sm">{names[color]}</span>
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
