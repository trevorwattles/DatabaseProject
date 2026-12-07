import Link from "next/link";
import { notFound } from "next/navigation";
import { saveMenuRecipeAction } from "@/actions/recipes";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { RecipeRows } from "@/components/recipe-rows";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { db } from "@/db";
import { formatDate, formatQty } from "@/lib/format";
import { ingredientOptions } from "@/lib/options";
import { atLeast, requireMember } from "@/lib/session";
import { getVariation, recipeHistory } from "@/server/catalog";

export default async function RecipeEditor(props: PageProps<"/recipes/[variationId]">) {
  const { variationId } = await props.params;
  const { ctx, location, role } = await requireMember();
  const variation = await getVariation(db, ctx, variationId);
  if (!variation) notFound();
  const [history, options] = await Promise.all([
    recipeHistory(db, ctx, { menuItemVariationId: variationId }),
    ingredientOptions(ctx, location.id),
  ]);
  const current = history.find((v) => v.to === null);
  const tz = location.timezone;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-4">
        <div>
          <Link href="/recipes" className="text-muted-foreground text-sm underline">Recipes</Link>
          <h1 className="page-title">{variation.item} ({variation.name})</h1>
          <p className="text-muted-foreground text-sm">
            Saving creates a new version. Past sales keep using the version that was in effect when they happened.
          </p>
        </div>
        <Card>
          <CardHeader>
            <CardTitle>{current ? "Current recipe" : "New recipe"}</CardTitle>
            <CardDescription>Amounts per one sold item. Prepped items (like sauce) expand to their raw ingredients.</CardDescription>
          </CardHeader>
          <CardContent>
            {atLeast(role, "manager") ? (
              <ActionForm action={saveMenuRecipeAction} resetOnSuccess={false}>
                <input type="hidden" name="variationId" value={variationId} />
                <RecipeRows
                  options={options}
                  lines={(current?.lines ?? []).map((l) => ({ ingredientId: l.ingredientId, qty: String(Number(l.qtyBase)), unit: l.baseUnit }))}
                />
                <SubmitButton>Save new version</SubmitButton>
              </ActionForm>
            ) : (
              <p className="text-muted-foreground text-sm">Only managers can edit recipes.</p>
            )}
          </CardContent>
        </Card>
      </div>

      <Card className="h-fit">
        <CardHeader>
          <CardTitle>Versions</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          {history.length === 0 && <p className="text-muted-foreground">No versions yet.</p>}
          {history.map((v) => (
            <div key={v.id}>
              <div className="font-medium">
                {v.from ? formatDate(v.from, tz) : "Beginning"} → {v.to ? formatDate(v.to, tz) : "now"}
              </div>
              <ul className="text-muted-foreground">
                {v.lines.map((l) => (
                  <li key={l.ingredientId}>{formatQty(l.qtyBase, l.baseUnit)} {l.name}</li>
                ))}
              </ul>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
