import { Field } from "@/components/ui/field";
import type { Category } from "@/lib/categories";

/** Smaller categories stand under the one that they belong to. */
export function CategoryField({ categories, onChange, value }: { categories: Category[]; onChange: (categoryId: string) => void; value: string }) {
  const main = categories.filter(({ parentId }) => !categories.some(({ id }) => id === parentId));

  return (
    <Field label="Category">
      <select className="field" name="categoryId" onChange={(event) => onChange(event.target.value)} required value={value}>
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
  );
}
