import { addSupplierAction, addSupplierItemAction } from "@/actions/catalog";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { IngredientPicker } from "@/components/ingredient-picker";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { db } from "@/db";
import { formatMoney, formatQty, formatUnitCost } from "@/lib/format";
import { ingredientOptions } from "@/lib/options";
import { atLeast, requireMember } from "@/lib/session";
import { listSuppliers } from "@/server/catalog";
import Decimal from "decimal.js";

export default async function SuppliersPage() {
  const { ctx, location, role } = await requireMember();
  const [suppliers, options] = await Promise.all([
    listSuppliers(db, ctx),
    ingredientOptions(ctx, location.id, { includePrepped: false }),
  ]);
  const manager = atLeast(role, "manager");

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
      <div className="space-y-4">
        <h1 className="page-title">Suppliers</h1>
        {suppliers.map((s) => (
          <Card key={s.id}>
            <CardHeader>
              <CardTitle>{s.name}</CardTitle>
              <CardDescription>
                {s.email ?? "No email"} · {s.leadTimeDays}-day lead time
              </CardDescription>
            </CardHeader>
            <CardContent>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Ingredient</TableHead>
                    <TableHead>Pack</TableHead>
                    <TableHead className="text-right">Price</TableHead>
                    <TableHead className="text-right">Unit cost</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {s.items.map((i) => (
                    <TableRow key={i.id}>
                      <TableCell>{i.ingredient}</TableCell>
                      <TableCell>{i.packLabel} <span className="text-muted-foreground">({formatQty(i.packQtyBase, i.baseUnit)})</span></TableCell>
                      <TableCell className="text-right tabular-nums">{formatMoney(i.packPrice)}</TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatUnitCost(new Decimal(i.packPrice).div(i.packQtyBase).toString(), i.baseUnit)}
                      </TableCell>
                      <TableCell>{i.isPreferred && <Badge variant="outline">Preferred</Badge>}</TableCell>
                    </TableRow>
                  ))}
                  {s.items.length === 0 && (
                    <TableRow><TableCell colSpan={5} className="text-muted-foreground">No packs yet.</TableCell></TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        ))}
        {suppliers.length === 0 && <p className="text-muted-foreground text-sm">No suppliers yet.</p>}
      </div>

      {manager && (
        <div className="space-y-6">
          <Card>
            <CardHeader>
              <CardTitle>Add a pack</CardTitle>
              <CardDescription>What a supplier sells, its size, and its price. The preferred pack is what the reorder check orders.</CardDescription>
            </CardHeader>
            <CardContent>
              <ActionForm action={addSupplierItemAction}>
                <div className="space-y-1">
                  <Label>Supplier</Label>
                  <select name="supplierId" className="field" required>
                    {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                  </select>
                </div>
                <div className="space-y-1">
                  <Label>Ingredient, and how much is in one pack</Label>
                  <IngredientPicker options={options} names={{ ingredient: "ingredientId", qty: "packQty", unit: "packUnit" }} />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div className="space-y-1">
                    <Label htmlFor="packLabel">Label</Label>
                    <Input id="packLabel" name="packLabel" placeholder="50 lb sack" />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="packPrice">Pack price ($)</Label>
                    <Input id="packPrice" name="packPrice" type="number" step="0.01" min={0} required />
                  </div>
                </div>
                <div className="space-y-1">
                  <Label htmlFor="sku">SKU</Label>
                  <Input id="sku" name="sku" />
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="isPreferred" defaultChecked /> Preferred for this ingredient
                </label>
                <SubmitButton>Add pack</SubmitButton>
              </ActionForm>
            </CardContent>
          </Card>
          <Card>
            <CardHeader><CardTitle>Add a supplier</CardTitle></CardHeader>
            <CardContent>
              <ActionForm action={addSupplierAction}>
                <div className="space-y-1">
                  <Label htmlFor="sname">Name</Label>
                  <Input id="sname" name="name" required />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="email">Order email</Label>
                  <Input id="email" name="email" type="email" />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="leadTimeDays">Lead time (days)</Label>
                  <Input id="leadTimeDays" name="leadTimeDays" type="number" min={0} defaultValue={2} />
                </div>
                <SubmitButton>Add supplier</SubmitButton>
              </ActionForm>
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
