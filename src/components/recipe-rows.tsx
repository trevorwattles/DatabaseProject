import { IngredientPicker, type IngredientOption } from "@/components/ingredient-picker";

/** Rows of ingredient_N / qty_N / unit_N fields: existing lines plus blanks. */
export function RecipeRows({
  options,
  lines,
  blanks = 4,
  allowNegative,
}: {
  options: IngredientOption[];
  lines: { ingredientId: string; qty: string; unit: string }[];
  blanks?: number;
  allowNegative?: boolean;
}) {
  const rows = [...lines, ...Array.from({ length: blanks }, () => null)];
  return (
    <div className="space-y-2">
      {rows.map((line, n) => (
        <IngredientPicker
          key={n}
          options={options}
          names={{ ingredient: `ingredient_${n}`, qty: `qty_${n}`, unit: `unit_${n}` }}
          defaults={line ? { ingredient: line.ingredientId, qty: line.qty, unit: line.unit } : undefined}
          allowNegative={allowNegative}
        />
      ))}
    </div>
  );
}
