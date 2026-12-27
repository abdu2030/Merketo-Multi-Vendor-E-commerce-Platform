import { Field } from "@/components/ui/field";
import type { Category } from "@/lib/categories";
import type { Fees } from "@/lib/fees";

/** Smaller categories stand under the one that they belong to. */
export function CategoryField({ categories, fees, onChange, value }: { categories: Category[]; fees: Fees | null; onChange: (categoryId: string) => void; value: string }) {
  const main = categories.filter(({ parentId }) => !categories.some(({ id }) => id === parentId));

  return (
    <div>
      <Field label="Category">
        <select aria-describedby={fees && value ? "category-fee" : undefined} className="field" name="categoryId" onChange={(event) => onChange(event.target.value)} required value={value}>
          <option value="">Choose one</option>
          {main.map(({ id, name }) => {
            const inside = categories.filter(({ parentId }) => parentId === id);

            return [
              <option key={id} value={id}>
                {name}
              </option>,
              ...inside.map((category) => (
                <option key={category.id} value={category.id}>
                  {name}: {category.name}
                </option>
              ))
            ];
          })}
        </select>
      </Field>
      {fees && value ? (
        <p className="mt-1.5 text-sm text-muted" id="category-fee">
          We keep {(fees.byCategory[value] ?? fees.basisPoints) / 100}% of the price when it sells.
        </p>
      ) : null}
    </div>
  );
}
