import { randomUUID } from "node:crypto";
import Decimal from "decimal.js";
import Link from "next/link";
import { notFound } from "next/navigation";
import { receiveAction, sendPoAction } from "@/actions/operations";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { db } from "@/db";
import { formatDate, formatMoney, formatQty, statusLabel } from "@/lib/format";
import { atLeast, requireMember } from "@/lib/session";
import { getPurchaseOrder } from "@/server/purchasing";

export default async function PurchaseOrderPage(props: PageProps<"/orders/[id]">) {
  const { id } = await props.params;
  const { ctx, location, role } = await requireMember();
  const po = await getPurchaseOrder(db, ctx, id);
  if (!po) notFound();
  const manager = atLeast(role, "manager");
  const total = po.lines.reduce((s, l) => s.plus(new Decimal(l.qtyPacks).times(l.packPrice)), new Decimal(0));
  const receivable = po.status === "sent" || po.status === "partially_received";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <Link href="/orders" className="text-muted-foreground text-sm underline">Orders</Link>
          <h1 className="page-title">
            {po.poNumber} · {po.supplier} <Badge className="ml-2 align-middle" variant="secondary">{statusLabel[po.status]}</Badge>
          </h1>
          <p className="text-muted-foreground text-sm">
            {po.sentAt ? `Sent ${formatDate(po.sentAt, location.timezone)} · expected ${po.expectedOn}` : "Not sent yet"}
            {po.supplierEmail ? ` · ${po.supplierEmail}` : ""}
          </p>
        </div>
        {manager && po.status === "draft" && (
          <ActionForm action={sendPoAction} className="space-y-1">
            <input type="hidden" name="purchaseOrderId" value={po.id} />
            <SubmitButton>Mark as sent</SubmitButton>
          </ActionForm>
        )}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Lines</CardTitle>
          <CardDescription>Total {formatMoney(total.toString())}</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Ingredient</TableHead>
                <TableHead>Pack</TableHead>
                <TableHead className="text-right">Packs</TableHead>
                <TableHead className="text-right">Pack price</TableHead>
                <TableHead className="text-right">Line total</TableHead>
                <TableHead className="text-right">Received</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {po.lines.map((l) => (
                <TableRow key={l.id}>
                  <TableCell>{l.ingredient}</TableCell>
                  <TableCell>{l.packLabel}</TableCell>
                  <TableCell className="text-right tabular-nums">{Number(l.qtyPacks)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(l.packPrice)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(new Decimal(l.qtyPacks).times(l.packPrice).toString())}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {formatQty(l.receivedBase, l.baseUnit)} / {formatQty(new Decimal(l.qtyPacks).times(l.packQtyBase).toString(), l.baseUnit)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      {manager && receivable && (
        <Card>
          <CardHeader>
            <CardTitle>Receive delivery</CardTitle>
            <CardDescription>
              Enter what arrived and what the invoice charged. This writes delivery movements and updates average cost.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ActionForm action={receiveAction} resetOnSuccess={false}>
              <input type="hidden" name="purchaseOrderId" value={po.id} />
              <input type="hidden" name="supplierId" value={po.supplierId} />
              {/* One key per form load: a double submit becomes a no-op. */}
              <input type="hidden" name="idempotencyKey" value={randomUUID()} />
              <div className="divide-y">
                {po.lines.map((l) => {
                  const remaining = Decimal.max(
                    0,
                    new Decimal(l.qtyPacks).minus(new Decimal(l.receivedBase).div(l.packQtyBase)),
                  );
                  return (
                    <div key={l.id} className="grid grid-cols-[1fr_6rem_7rem] items-center gap-2 py-2">
                      <div className="text-sm">
                        {l.ingredient} <span className="text-muted-foreground">({l.packLabel})</span>
                      </div>
                      <input type="hidden" name={`ingredient_${l.id}`} value={l.ingredientId} />
                      <input type="hidden" name={`packbase_${l.id}`} value={l.packQtyBase} />
                      <Input name={`packs_${l.id}`} type="number" step="any" min={0} defaultValue={remaining.toNumber()} aria-label="Packs received" />
                      <Input name={`total_${l.id}`} type="number" step="0.01" min={0} defaultValue={remaining.times(l.packPrice).toDecimalPlaces(2).toNumber()} aria-label="Invoice line total ($)" />
                    </div>
                  );
                })}
              </div>
              <p className="text-muted-foreground text-xs">Columns: packs received, invoice line total ($).</p>
              <SubmitButton>Receive</SubmitButton>
            </ActionForm>
          </CardContent>
        </Card>
      )}
    </div>
  );
}
