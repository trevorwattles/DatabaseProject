"use client";

// Ingredient + quantity + unit fields. The unit list follows the chosen
// ingredient, so people only see units that can convert to its base unit.
import { useState } from "react";
import { Input } from "@/components/ui/input";

export type IngredientOption = { id: string; name: string; units: string[]; defaultUnit: string };

export function IngredientPicker({
  options,
  names = { ingredient: "ingredient", qty: "qty", unit: "unit" },
  defaults,
  extra,
  allowNegative,
}: {
  options: IngredientOption[];
  names?: { ingredient: string; qty: string; unit: string };
  defaults?: { ingredient?: string; qty?: string; unit?: string };
  /** Extra choices (e.g. whole dishes as "dish:<id>"), always counted "each". */
  extra?: { label: string; options: { value: string; label: string }[] };
  allowNegative?: boolean;
}) {
  const [selected, setSelected] = useState(defaults?.ingredient ?? "");
  const isExtra = selected.startsWith("dish:");
  const ingredient = options.find((o) => o.id === selected || `ingredient:${o.id}` === selected);
  const units = isExtra ? ["each"] : ingredient?.units ?? [];
  const [unit, setUnit] = useState(defaults?.unit ?? "");
  const effectiveUnit = units.includes(unit) ? unit : ingredient?.defaultUnit ?? units[0] ?? "";

  return (
    <div className="grid grid-cols-[1fr_6rem_6rem] gap-2">
      <select
        name={names.ingredient}
        className="field"
        value={selected}
        onChange={(e) => setSelected(e.target.value)}
      >
        <option value="">Choose…</option>
        {extra ? (
          <>
            <optgroup label="Ingredients">
              {options.map((o) => (
                <option key={o.id} value={`ingredient:${o.id}`}>{o.name}</option>
              ))}
            </optgroup>
            <optgroup label={extra.label}>
              {extra.options.map((o) => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </optgroup>
          </>
        ) : (
          options.map((o) => (
            <option key={o.id} value={o.id}>{o.name}</option>
          ))
        )}
      </select>
      <Input
        name={names.qty}
        type="number"
        step="any"
        min={allowNegative ? undefined : 0}
        placeholder="Qty"
        defaultValue={defaults?.qty}
        inputMode="decimal"
      />
      <select
        name={names.unit}
        className="field"
        value={effectiveUnit}
        onChange={(e) => setUnit(e.target.value)}
      >
        {units.map((u) => (
          <option key={u}>{u}</option>
        ))}
      </select>
    </div>
  );
}
