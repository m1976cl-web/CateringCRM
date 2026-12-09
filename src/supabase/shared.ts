import {
  clampStock,
  type PurchaseOrderStatus,
  type StockMovementKind,
} from "../../shared/procurement";
import { normalizeRole } from "../../shared/roles";
import type {
  IngredientUnit,
  QuoteItem,
  QuoteStatus,
  ShoppingListStatus,
} from "../../shared/types";
import type {
  AuthUser,
  PurchaseOrder,
  QuotePayment,
  ShoppingList,
  StockMovement,
} from "../api";
import { getSupabase } from "../supabase";

export type IngredientRow = {
  id: number;
  name: string;
  unit: IngredientUnit;
  supplier_id: number | null;
  unit_price: number | null;
  stock_qty?: number | null;
  min_stock?: number | null;
  created_at: string;
  updated_at: string;
};

export type QuoteRow = {
  id: number;
  event_id: number;
  quote_number: string | null;
  quote_date: string;
  items: QuoteItem[];
  total: number;
  notes: string | null;
  status: QuoteStatus;
  deposit_amount?: number | null;
  food_cost?: number | null;
  version?: number | null;
  parent_quote_id?: number | null;
  public_token?: string | null;
  due_date?: string | null;
  valid_until?: string | null;
  last_contacted_at?: string | null;
  created_at: string;
  updated_at: string;
};

export type QuotePaymentRow = {
  id: number;
  quote_id: number;
  amount: number;
  paid_at: string;
  method: QuotePayment["method"];
  notes: string | null;
};

export type AuthRpcUser = { id: number; email: string; name: string; role?: string | null };
export type AuthRpcSession = { user: AuthRpcUser; token: string };

export type ShoppingListRow = {
  id: number;
  event_id: number;
  status: ShoppingListStatus;
  generated_at: string;
};

export type ShoppingItemRow = {
  id: number;
  shopping_list_id: number;
  ingredient_id: number;
  quantity: number;
  unit: IngredientUnit;
  purchased: boolean;
};

export type CloudMovementRow = {
  id: number;
  ingredient_id: number;
  qty: number;
  kind: StockMovementKind;
  note: string | null;
  event_id: number | null;
  purchase_order_id: number | null;
  created_at: string;
};

export function fail(message: string): never {
  throw new Error(message);
}

export function assertOk<T>(data: T | null, error: { message: string } | null, fallback: string): T {
  if (error) throw new Error(error.message || fallback);
  if (data === null || data === undefined) fail(fallback);
  return data;
}

export function iso(value: string | Date): string {
  return typeof value === "string" ? value : value.toISOString();
}

export async function rpcJson<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await getSupabase().rpc(fn, args);
  if (error) fail(error.message);
  return data as T;
}

export function toPublicUser(row: {
  id: number;
  email: string;
  name: string;
  role?: string | null;
}): AuthUser {
  return { id: row.id, email: row.email, name: row.name, role: normalizeRole(row.role) };
}

export async function applyCloudDelta(
  ingredientId: number,
  delta: number,
  kind: StockMovementKind,
  meta: { note?: string | null; eventId?: number | null; purchaseOrderId?: number | null },
): Promise<number> {
  const db = getSupabase();
  const { data, error } = await db
    .from("ingredients")
    .select("id, stock_qty")
    .eq("id", ingredientId)
    .maybeSingle();
  const ing = assertOk(
    data as { id: number; stock_qty: number | null } | null,
    error,
    "Ingrediente no encontrado",
  );
  const { next, applied } = clampStock(ing.stock_qty ?? 0, delta);
  if (applied === 0) return 0;
  const { error: upErr } = await db
    .from("ingredients")
    .update({ stock_qty: next, updated_at: new Date().toISOString() })
    .eq("id", ingredientId);
  if (upErr) throw new Error(upErr.message);
  const { error: movErr } = await db.from("stock_movements").insert({
    ingredient_id: ingredientId,
    qty: applied,
    kind,
    note: meta.note ?? null,
    event_id: meta.eventId ?? null,
    purchase_order_id: meta.purchaseOrderId ?? null,
  });
  if (movErr) throw new Error(movErr.message);
  return applied;
}

export async function logCloudMovement(
  ingredientId: number,
  qty: number,
  kind: StockMovementKind,
  meta: { note?: string | null; eventId?: number | null; purchaseOrderId?: number | null },
): Promise<void> {
  if (qty === 0) return;
  const { error } = await getSupabase().from("stock_movements").insert({
    ingredient_id: ingredientId,
    qty,
    kind,
    note: meta.note ?? null,
    event_id: meta.eventId ?? null,
    purchase_order_id: meta.purchaseOrderId ?? null,
  });
  if (error) throw new Error(error.message);
}

export async function loadShoppingList(list: ShoppingListRow): Promise<ShoppingList> {
  const db = getSupabase();
  const { data: items, error } = await db
    .from("shopping_list_items")
    .select("*")
    .eq("shopping_list_id", list.id);
  if (error) throw new Error(error.message);

  const rows = (items as ShoppingItemRow[] | null) ?? [];
  const ingredientIds = rows.map((i) => i.ingredient_id);
  const { data: ings } = ingredientIds.length
    ? await db.from("ingredients").select("*").in("id", ingredientIds)
    : { data: [] as IngredientRow[] };
  const suppliersNeeded = [
    ...new Set(
      ((ings as IngredientRow[] | null) ?? [])
        .map((i) => i.supplier_id)
        .filter((id): id is number => id != null),
    ),
  ];
  const { data: suppliers } = suppliersNeeded.length
    ? await db.from("suppliers").select("id, name").in("id", suppliersNeeded)
    : { data: [] as Array<{ id: number; name: string }> };
  const supplierName = new Map((suppliers ?? []).map((s) => [s.id, s.name]));
  const ingById = new Map(((ings as IngredientRow[] | null) ?? []).map((i) => [i.id, i]));

  return {
    id: list.id,
    eventId: list.event_id,
    status: list.status,
    generatedAt: iso(list.generated_at),
    items: rows.map((i) => {
      const cat = ingById.get(i.ingredient_id);
      return {
        id: i.id,
        ingredientId: i.ingredient_id,
        quantity: i.quantity,
        unit: i.unit,
        purchased: i.purchased,
        name: cat?.name ?? "—",
        supplierId: cat?.supplier_id ?? null,
        supplierName: cat?.supplier_id ? (supplierName.get(cat.supplier_id) ?? null) : null,
        unitPrice: cat?.unit_price ?? null,
      };
    }),
  };
}

export async function loadCloudOrders(eventId?: number): Promise<PurchaseOrder[]> {
  const db = getSupabase();
  let query = db.from("purchase_orders").select("*").order("ordered_at", { ascending: false });
  if (eventId) query = query.eq("event_id", eventId);
  const { data, error } = await query;
  const orders = assertOk(
    data as Array<{
      id: number;
      supplier_id: number | null;
      event_id: number | null;
      status: PurchaseOrderStatus;
      invoice_number: string | null;
      invoice_total: number | null;
      notes: string | null;
      ordered_at: string;
      received_at: string | null;
    }> | null,
    error,
    "No se pudieron cargar las órdenes",
  );
  if (!orders.length) return [];
  const ids = orders.map((order) => order.id);
  const { data: itemData, error: itemErr } = await db
    .from("purchase_order_items")
    .select("*")
    .in("purchase_order_id", ids);
  const itemRows = assertOk(
    itemData as Array<{
      id: number;
      purchase_order_id: number;
      ingredient_id: number;
      quantity: number;
      unit: IngredientUnit;
      unit_price: number;
      received_qty: number;
    }> | null,
    itemErr,
    "No se pudieron cargar los ítems",
  );
  const ingredientIds = [...new Set(itemRows.map((item) => item.ingredient_id))];
  const supplierIds = [
    ...new Set(orders.map((order) => order.supplier_id).filter((id): id is number => id != null)),
  ];
  const eventIds = [
    ...new Set(orders.map((order) => order.event_id).filter((id): id is number => id != null)),
  ];
  const [{ data: ingData }, { data: supplierData }, { data: eventData }] = await Promise.all([
    ingredientIds.length
      ? db.from("ingredients").select("id, name").in("id", ingredientIds)
      : Promise.resolve({ data: [] as Array<{ id: number; name: string }> }),
    supplierIds.length
      ? db.from("suppliers").select("id, name").in("id", supplierIds)
      : Promise.resolve({ data: [] as Array<{ id: number; name: string }> }),
    eventIds.length
      ? db.from("events").select("id, title").in("id", eventIds)
      : Promise.resolve({ data: [] as Array<{ id: number; title: string }> }),
  ]);
  const names = new Map((ingData ?? []).map((row) => [row.id, row.name]));
  const supplierNames = new Map((supplierData ?? []).map((row) => [row.id, row.name]));
  const eventTitles = new Map((eventData ?? []).map((row) => [row.id, row.title]));
  return orders.map((order) => ({
    id: order.id,
    supplierId: order.supplier_id,
    supplierName: order.supplier_id ? (supplierNames.get(order.supplier_id) ?? null) : null,
    eventId: order.event_id,
    eventTitle: order.event_id ? (eventTitles.get(order.event_id) ?? null) : null,
    status: order.status,
    invoiceNumber: order.invoice_number,
    invoiceTotal: order.invoice_total,
    notes: order.notes,
    orderedAt: iso(order.ordered_at),
    receivedAt: order.received_at ? iso(order.received_at) : null,
    items: itemRows
      .filter((item) => item.purchase_order_id === order.id)
      .map((item) => ({
        id: item.id,
        ingredientId: item.ingredient_id,
        name: names.get(item.ingredient_id) ?? "Ingrediente",
        quantity: item.quantity,
        unit: item.unit,
        unitPrice: item.unit_price,
        receivedQty: item.received_qty,
      })),
  }));
}

function mapCloudMovement(
  row: CloudMovementRow,
  ings: Map<number, { name: string; unit: IngredientUnit }>,
  titles: Map<number, string>,
): StockMovement {
  const ing = ings.get(row.ingredient_id);
  return {
    id: row.id,
    ingredientId: row.ingredient_id,
    ingredientName: ing?.name ?? "Ingrediente",
    unit: ing?.unit ?? "unidad",
    qty: row.qty,
    kind: row.kind,
    note: row.note,
    eventId: row.event_id,
    eventTitle: row.event_id ? (titles.get(row.event_id) ?? null) : null,
    purchaseOrderId: row.purchase_order_id,
    createdAt: iso(row.created_at),
  };
}

async function hydrateMovements(rows: CloudMovementRow[]): Promise<StockMovement[]> {
  if (!rows.length) return [];
  const db = getSupabase();
  const ingredientIds = [...new Set(rows.map((row) => row.ingredient_id))];
  const eventIds = [
    ...new Set(rows.map((row) => row.event_id).filter((id): id is number => id != null)),
  ];
  const [{ data: ingData }, { data: eventData }] = await Promise.all([
    db.from("ingredients").select("id, name, unit").in("id", ingredientIds),
    eventIds.length
      ? db.from("events").select("id, title").in("id", eventIds)
      : Promise.resolve({ data: [] as Array<{ id: number; title: string }> }),
  ]);
  const ings = new Map(
    ((ingData as Array<{ id: number; name: string; unit: IngredientUnit }> | null) ?? []).map(
      (row) => [row.id, row],
    ),
  );
  const titles = new Map((eventData ?? []).map((row) => [row.id, row.title]));
  return rows.map((row) => mapCloudMovement(row, ings, titles));
}

export async function loadCloudMovements(ingredientId?: number): Promise<StockMovement[]> {
  const db = getSupabase();
  let query = db
    .from("stock_movements")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(50);
  if (ingredientId) query = query.eq("ingredient_id", ingredientId);
  const { data, error } = await query;
  const rows = assertOk(
    data as CloudMovementRow[] | null,
    error,
    "No se pudieron cargar los movimientos",
  );
  return hydrateMovements(rows);
}

export async function listAllCloudMovements(): Promise<StockMovement[]> {
  const db = getSupabase();
  const page = 1000;
  const rows: CloudMovementRow[] = [];
  for (let from = 0; ; from += page) {
    const { data, error } = await db
      .from("stock_movements")
      .select("*")
      .order("created_at", { ascending: false })
      .range(from, from + page - 1);
    if (error) throw new Error(error.message);
    const batch = (data as CloudMovementRow[] | null) ?? [];
    rows.push(...batch);
    if (batch.length < page) break;
  }
  return hydrateMovements(rows);
}

export async function listCloudShoppingLists(): Promise<ShoppingList[]> {
  const db = getSupabase();
  const page = 1000;
  const lists: ShoppingListRow[] = [];
  for (let from = 0; ; from += page) {
    const { data, error } = await db
      .from("shopping_lists")
      .select("*")
      .range(from, from + page - 1);
    if (error) throw new Error(error.message);
    const batch = (data as ShoppingListRow[] | null) ?? [];
    lists.push(...batch);
    if (batch.length < page) break;
  }
  const out: ShoppingList[] = [];
  for (const list of lists) out.push(await loadShoppingList(list));
  return out;
}
