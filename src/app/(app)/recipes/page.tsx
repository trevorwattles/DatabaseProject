import Link from "next/link";
import { addMenuItemAction } from "@/actions/catalog";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { db } from "@/db";
import { formatMoney } from "@/lib/format";
import { atLeast, requireMember } from "@/lib/session";
import { listMenu } from "@/server/catalog";

export default async function RecipesPage() {
  const { ctx, role } = await requireMember();
  const menu = await listMenu(db, ctx);
  const unmapped = menu.filter((m) => !m.mapped).length;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h1 className="page-title">Recipes</h1>
            <p className="text-muted-foreground text-sm">
              Map each menu item to what it uses. Every sale depletes these ingredients.
              {unmapped > 0 && ` ${unmapped} not mapped yet.`}
            </p>
          </div>
          <Link href="/recipes/modifiers" className="text-sm underline">Modifiers →</Link>
        </div>
        <Card>
          <CardContent>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Item</TableHead>
                  <TableHead>Variation</TableHead>
                  <TableHead className="text-right">Price</TableHead>
                  <TableHead>Recipe</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {menu.map((m) => (
                  <TableRow key={m.variationId}>
                    <TableCell>
                      {m.item}
                      {m.category && <span className="text-muted-foreground ml-2 text-xs">{m.category}</span>}
                    </TableCell>
                    <TableCell>{m.variation}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatMoney(m.price)}</TableCell>
                    <TableCell>
                      <Link href={`/recipes/${m.variationId}`}>
                        {m.mapped ? <Badge variant="outline">Mapped</Badge> : <Badge variant="destructive">Not mapped</Badge>}
                      </Link>
                    </TableCell>
                  </TableRow>
                ))}
                {menu.length === 0 && (
                  <TableRow><TableCell colSpan={4} className="text-muted-foreground">No menu items yet.</TableCell></TableRow>
                )}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      </div>

      {atLeast(role, "manager") && (
        <Card className="h-fit">
          <CardHeader>
            <CardTitle>Add a menu item</CardTitle>
            <CardDescription>Square&apos;s catalog import will fill these in too.</CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={addMenuItemAction}>
              <div className="space-y-1">
                <Label htmlFor="name">Name</Label>
                <Input id="name" name="name" required />
              </div>
              <div className="space-y-1">
                <Label htmlFor="category">Category</Label>
                <Input id="category" name="category" />
              </div>
              <div className="space-y-1">
                <Label htmlFor="variations">Variations</Label>
                <Input id="variations" name="variations" placeholder="Regular, Large" />
              </div>
              <SubmitButton>Add</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
