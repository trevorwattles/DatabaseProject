import Link from "next/link";
import { reorderCheckAction } from "@/actions/operations";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { db } from "@/db";
import { formatDate, formatMoney, statusLabel } from "@/lib/format";
import { atLeast, requireMember } from "@/lib/session";
import { listPurchaseOrders } from "@/server/purchasing";

export default async function OrdersPage() {
  const { ctx, location, role } = await requireMember();
  const orders = await listPurchaseOrders(db, ctx, location.id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="page-title">Purchase orders</h1>
          <p className="text-muted-foreground text-sm">
            The reorder check drafts one order per supplier for items at or below their reorder point,
            counting what&apos;s already on order.
          </p>
        </div>
        {atLeast(role, "manager") && (
          <ActionForm action={reorderCheckAction} className="space-y-1">
            <SubmitButton>Run reorder check</SubmitButton>
          </ActionForm>
        )}
      </div>
      <Card>
        <CardHeader>
          <CardTitle>Orders</CardTitle>
          <CardDescription>{orders.length} total</CardDescription>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>PO</TableHead>
                <TableHead>Supplier</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Lines</TableHead>
                <TableHead className="text-right">Total</TableHead>
                <TableHead>Sent</TableHead>
                <TableHead>Expected</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {orders.map((o) => (
                <TableRow key={o.id}>
                  <TableCell><Link href={`/orders/${o.id}`} className="font-medium underline">{o.poNumber}</Link></TableCell>
                  <TableCell>{o.supplier}</TableCell>
                  <TableCell>
                    <Badge variant={o.status === "draft" ? "secondary" : o.status === "received" ? "outline" : "default"}>
                      {statusLabel[o.status]}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">{o.lines}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatMoney(o.total)}</TableCell>
                  <TableCell>{formatDate(o.sentAt, location.timezone)}</TableCell>
                  <TableCell>{o.expectedOn ?? "—"}</TableCell>
                </TableRow>
              ))}
              {orders.length === 0 && (
                <TableRow><TableCell colSpan={7} className="text-muted-foreground">No orders yet.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
