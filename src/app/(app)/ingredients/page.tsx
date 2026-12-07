import Link from "next/link";
import { addIngredientAction } from "@/actions/catalog";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { db } from "@/db";
import { formatQty, formatUnitCost } from "@/lib/format";
import { atLeast, requireMember } from "@/lib/session";
import { listIngredients, listUnits } from "@/server/catalog";

export default async function IngredientsPage() {
  const { ctx, location, role } = await requireMember();
  const [ingredients, units] = await Promise.all([listIngredients(db, ctx, location.id), listUnits(db)]);
  const baseUnits = units.filter((u) => u.dimension !== "package");

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-4">
        <div>
          <h1 className="page-title">Ingredients</h1>
          <p className="text-muted-foreground text-sm">
            Everything is stored in each ingredient&apos;s base unit. Open one to set par levels, conversions, and prep recipes.
          </p>
        </div>
        <Card>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Base unit</TableHead>
                  <TableHead>Counted in</TableHead>
                  <TableHead className="text-right">Par</TableHead>
                  <TableHead className="text-right">Reorder at</TableHead>
                  <TableHead className="text-right">Avg cost</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {ingredients.map((i) => (
                  <TableRow key={i.id}>
                    <TableCell>
                      <Link href={`/ingredients/${i.id}`} className="font-medium underline">{i.name}</Link>
                      {i.isPrepped && <Badge variant="secondary" className="ml-2">Prepped</Badge>}
                      {i.category && <span className="text-muted-foreground ml-2 text-xs">{i.category}</span>}
                    </TableCell>
                    <TableCell>{i.baseUnit}</TableCell>
                    <TableCell>{i.countUnit ?? "—"}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatQty(i.parLevel, i.baseUnit)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatQty(i.reorderPoint, i.baseUnit)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatUnitCost(i.avgCost, i.baseUnit)}</TableCell>
                  </TableRow>
                ))}
                {ingredients.length === 0 && (
                  <TableRow><TableCell colSpan={6} className="text-muted-foreground">No ingredients yet.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {atLeast(role, "manager") && (
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Add an ingredient</CardTitle>
            <CardDescription>Pick the smallest unit you&apos;d measure it in.</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={addIngredientAction}>
              <div className="space-y-1">
                <Label htmlFor="name">Name</Label>
                <Input id="name" name="name" required />
              </div>
              <div className="space-y-1">
                <Label htmlFor="category">Category</Label>
                <Input id="category" name="category" placeholder="Dairy" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="baseUnit">Base unit</Label>
                <select id="baseUnit" name="baseUnit" className="field" defaultValue="g">
                  {baseUnits.map((u) => <option key={u.code} value={u.code}>{u.code} ({u.dimension})</option>)}
                </select>
              </div>
              <SubmitButton>Add</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
