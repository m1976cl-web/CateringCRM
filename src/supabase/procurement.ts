import {
  isOpenPurchaseStatus,
  isStockMovementKind,
  movementDelta,
  pendingOrderGroups,
  type StockMovementKind,
} from "../../shared/procurement";
import { convertQuantity, roundQty } from "../../shared/shopping";
import type { IngredientUnit } from "../../shared/types";
import type { PurchaseOrder, StockMovement } from "../api";
import { getSupabase } from "../supabase";
import {
  applyCloudDelta,
  assertOk,
  fail,
  loadCloudMovements,
  loadCloudOrders,
} from "./shared";

export const cloudProcurement = {
  listStockMovements(ingredientId?: number) {
    return loadCloudMovements(ingredientId);
  },

  async createStockMovement(body: {
    ingredientId: number;
    kind: StockMovementKind;
    qty: number;
    note?: string | null;
    eventId?: number | null;
  }): Promise<StockMovement> {
    if (!isStockMovementKind(body.kind)) fail("Tipo de movimiento no válido");
    const delta = movementDelta(body.kind, body.qty);
    if (delta === 0) fail("La cantidad debe ser distinta de cero");
    const applied = await applyCloudDelta(body.ingredientId, delta, body.kind, {
      note: body.note?.trim() || null,
      eventId: body.eventId ?? null,
    });
    if (applied === 0) fail("El stock no cambió. Revisa la cantidad.");
    const rows = await loadCloudMovements(body.ingredientId);
    const row = rows[0];
    if (!row) fail("No se pudo registrar el movimiento");
    return row;
  },

  listPurchaseOrders(eventId?: number) {
    return loadCloudOrders(eventId);
  },

  async createPurchaseOrders(eventId: number): Promise<PurchaseOrder[]> {
    const db = getSupabase();
    const existing = await loadCloudOrders(eventId);
    if (existing.some((order) => isOpenPurchaseStatus(order.status))) {
      fail("Ya hay una orden abierta para este evento. Recíbela o cancélala antes de crear otra.");
    }
    const { data: list, error: listErr } = await db
      .from("shopping_lists")
      .select("id")
      .eq("event_id", eventId)
      .maybeSingle();
    const shopping = assertOk(
      list as { id: number } | null,
      listErr,
      "No hay lista de compras. Genérala primero.",
    );
    const { data: itemData, error: itemErr } = await db
      .from("shopping_list_items")
      .select("*")
      .eq("shopping_list_id", shopping.id);
    const items = assertOk(
      itemData as Array<{
        ingredient_id: number;
        quantity: number;
        unit: IngredientUnit;
        purchased: boolean;
      }> | null,
      itemErr,
      "No se pudo leer la lista",
    );
    const ingredientIds = [...new Set(items.map((item) => item.ingredient_id))];
    const { data: ingData } = ingredientIds.length
      ? await db
          .from("ingredients")
          .select("id, name, unit, unit_price, supplier_id")
          .in("id", ingredientIds)
      : {
          data: [] as Array<{
            id: number;
            name: string;
            unit: IngredientUnit;
            unit_price: number | null;
            supplier_id: number | null;
          }>,
        };
    const byId = new Map((ingData ?? []).map((row) => [row.id, row]));
    const groups = pendingOrderGroups(
      items.map((item) => {
        const ing = byId.get(item.ingredient_id);
        return {
          ingredientId: item.ingredient_id,
          name: ing?.name ?? "Ingrediente",
          unit: item.unit,
          quantity: item.quantity,
          unitPrice: ing?.unit_price ?? null,
          supplierId: ing?.supplier_id ?? null,
          purchased: item.purchased,
          catalogUnit: ing?.unit ?? item.unit,
        };
      }),
    );
    if (!groups.length) fail("No hay ítems pendientes para ordenar.");
    const createdIds: number[] = [];
    for (const group of groups) {
      const { data, error } = await db
        .from("purchase_orders")
        .insert({ supplier_id: group.supplierId, event_id: eventId, status: "enviada" })
        .select("id")
        .single();
      const order = assertOk(data as { id: number } | null, error, "No se pudo crear la orden");
      const { error: linesErr } = await db.from("purchase_order_items").insert(
        group.lines.map((line) => ({
          purchase_order_id: order.id,
          ingredient_id: line.ingredientId,
          quantity: line.quantity,
          unit: line.unit,
          unit_price: line.unitPrice,
          received_qty: 0,
        })),
      );
      if (linesErr) throw new Error(linesErr.message);
      createdIds.push(order.id);
    }
    const orders = await loadCloudOrders(eventId);
    return orders.filter((order) => createdIds.includes(order.id));
  },

  async receivePurchaseOrder(
    id: number,
    body: {
      invoiceNumber?: string | null;
      invoiceTotal?: number | null;
      items: Array<{ id: number; receivedQty: number }>;
    },
  ): Promise<PurchaseOrder> {
    const db = getSupabase();
    const orders = await loadCloudOrders();
    const order = orders.find((row) => row.id === id);
    if (!order) fail("Orden no encontrada");
    if (order.status === "cancelada") fail("La orden está cancelada");
    const requested = new Map(body.items.map((item) => [item.id, item.receivedQty]));
    const list = order.eventId
      ? ((
          await db.from("shopping_lists").select("id").eq("event_id", order.eventId).maybeSingle()
        ).data as { id: number } | null)
      : null;
    let receivedSomething = false;
    for (const item of order.items) {
      const target = requested.has(item.id)
        ? (requested.get(item.id) as number)
        : item.quantity;
      if (target + 1e-9 < item.receivedQty) {
        fail(`No se puede recibir menos de lo ya ingresado en ${item.name}`);
      }
      const add = roundQty(target - item.receivedQty);
      if (!(add > 0)) continue;
      let alreadyPurchased = false;
      if (list) {
        const { data: line } = await db
          .from("shopping_list_items")
          .select("purchased")
          .eq("shopping_list_id", list.id)
          .eq("ingredient_id", item.ingredientId)
          .maybeSingle();
        alreadyPurchased = Boolean((line as { purchased: boolean } | null)?.purchased);
      }
      if (!(alreadyPurchased && item.receivedQty === 0)) {
        const { data: ing, error: ingErr } = await db
          .from("ingredients")
          .select("unit, name")
          .eq("id", item.ingredientId)
          .maybeSingle();
        const catalog = assertOk(
          ing as { unit: IngredientUnit; name: string } | null,
          ingErr,
          "Ingrediente no encontrado",
        );
        const delta = convertQuantity(add, item.unit, catalog.unit);
        if (delta == null) {
          fail(
            `No se puede sumar ${catalog.name}: la unidad de la orden no coincide con el catálogo`,
          );
        }
        await applyCloudDelta(item.ingredientId, delta, "recepcion", {
          note: `Recepción orden #${id}`,
          eventId: order.eventId,
          purchaseOrderId: id,
        });
      }
      const { error: qtyErr } = await db
        .from("purchase_order_items")
        .update({ received_qty: roundQty(item.receivedQty + add) })
        .eq("id", item.id);
      if (qtyErr) throw new Error(qtyErr.message);
      if (list) {
        await db
          .from("shopping_list_items")
          .update({ purchased: true })
          .eq("shopping_list_id", list.id)
          .eq("ingredient_id", item.ingredientId);
      }
      receivedSomething = true;
    }
    if (!receivedSomething) fail("Indica cuánto recibiste");
    const freshList = await loadCloudOrders(order.eventId ?? undefined);
    const fresh = freshList.find((row) => row.id === id);
    if (!fresh) fail("Orden no encontrada");
    const complete = fresh.items.every((item) => item.receivedQty + 1e-9 >= item.quantity);
    const invoiceNumber =
      body.invoiceNumber != null && String(body.invoiceNumber).trim() !== ""
        ? String(body.invoiceNumber).trim()
        : fresh.invoiceNumber;
    const invoiceTotal =
      body.invoiceTotal != null && Number.isFinite(Number(body.invoiceTotal))
        ? Number(body.invoiceTotal)
        : fresh.invoiceTotal;
    const { error: upErr } = await db
      .from("purchase_orders")
      .update({
        status: complete ? "recibida" : "enviada",
        received_at: complete ? new Date().toISOString() : fresh.receivedAt,
        invoice_number: invoiceNumber,
        invoice_total: invoiceTotal,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id);
    if (upErr) throw new Error(upErr.message);
    const updated = (await loadCloudOrders(order.eventId ?? undefined)).find(
      (row) => row.id === id,
    );
    if (!updated) fail("Orden no encontrada");
    return updated;
  },

  async cancelPurchaseOrder(id: number): Promise<PurchaseOrder> {
    const orders = await loadCloudOrders();
    const order = orders.find((row) => row.id === id);
    if (!order) fail("Orden no encontrada");
    if (order.items.some((item) => item.receivedQty > 0)) {
      fail("Ya hay cantidades recibidas. No se puede cancelar.");
    }
    const { error } = await getSupabase()
      .from("purchase_orders")
      .update({ status: "cancelada", updated_at: new Date().toISOString() })
      .eq("id", id);
    if (error) throw new Error(error.message);
    return { ...order, status: "cancelada" };
  },
};
