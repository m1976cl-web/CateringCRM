import { applyPurchaseToStock, buildShoppingLines, convertQuantity, quantityAfterStock, roundQty } from "../shared/shopping";
import {
  clampStock,
  isOpenPurchaseStatus,
  isStockMovementKind,
  movementDelta,
  pendingOrderGroups,
  type PurchaseOrderStatus,
  type StockMovementKind,
} from "../shared/procurement";
import {
  quoteTotal,
  type ClientInput,
  type EventInput,
  type EventStatus,
  type IngredientInput,
  type IngredientUnit,
  type QuoteInput,
  type QuoteItem,
  type QuoteStatus,
  type RecipeInput,
  type ServiceType,
  type ShoppingListStatus,
  type SupplierInput,
} from "../shared/types";
import {
  eventStatusAfterQuote,
  paymentsFromQuoteInput,
  sumPayments,
} from "../shared/quoteLifecycle";
import { hashPassword, normalizeRecoveryCode, randomRecoveryCode, randomToken } from "../shared/password";
import {
  defaultPackingItems,
  parseDietaryTags,
  parseExpenses,
  parsePackingItems,
  parseStaff,
  parseTimeHm,
} from "../shared/ops";
import { normalizeRole } from "../shared/roles";
import { resolveValidUntil } from "../shared/quoteOffer";
import { parseDemoLoginFlag } from "../shared/demoLogin";
import { buildReadiness, type EventReadiness } from "../shared/eventReadiness";
import {
  planMenuConsumption,
  shouldConsumeMenu,
  stockShortMessage,
} from "../shared/eventConsumption";
import type {
  AuthUser,
  Client,
  Dashboard,
  EventDetail,
  EventSummary,
  Ingredient,
  PurchaseOrder,
  QuoteDetail,
  StockMovement,
  QuotePayment,
  QuoteSummary,
  Recipe,
  ShoppingList,
  Supplier,
} from "./api";
import {
  DEFAULT_COMPANY_SETTINGS,
  normalizeCompanySettings,
  type CompanySettings,
} from "../shared/companySettings";
import type { PublicQuoteView } from "./publicQuote";
import { getSupabase } from "./supabase";

type ClientRow = {
  id: number;
  name: string;
  phone: string | null;
  email: string | null;
  company: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

type SupplierRow = {
  id: number;
  name: string;
  contact_name: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

type IngredientRow = {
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

type RecipeRow = {
  id: number;
  name: string;
  yield_portions: number;
  category: string | null;
  suitable_services?: ServiceType[] | null;
  instructions: string | null;
  estimated_cost: number | null;
  image_url?: string | null;
  allergen_tags?: string[] | null;
  created_at: string;
  updated_at: string;
};

type RecipeIngredientRow = {
  id: number;
  recipe_id: number;
  ingredient_id: number;
  quantity: number;
};

type EventRow = {
  id: number;
  client_id: number;
  title: string;
  event_date: string;
  location: string | null;
  attendees: number;
  status: EventStatus;
  dietary_restrictions: string | null;
  dietary_tags?: string[] | null;
  setup_time?: string | null;
  service_time?: string | null;
  end_time?: string | null;
  venue_contact?: string | null;
  venue_phone?: string | null;
  packing_items?: unknown;
  expenses?: unknown;
  staff?: unknown;
  notes: string | null;
  estimated_cost: number | null;
  stock_consumed?: boolean | null;
  created_at: string;
  updated_at: string;
};

type QuoteRow = {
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

type QuotePaymentRow = {
  id: number;
  quote_id: number;
  amount: number;
  paid_at: string;
  method: QuotePayment["method"];
  notes: string | null;
};

type AuthRpcUser = { id: number; email: string; name: string; role?: string | null };
type AuthRpcSession = { user: AuthRpcUser; token: string };

type ShoppingListRow = {
  id: number;
  event_id: number;
  status: ShoppingListStatus;
  generated_at: string;
};

type ShoppingItemRow = {
  id: number;
  shopping_list_id: number;
  ingredient_id: number;
  quantity: number;
  unit: IngredientUnit;
  purchased: boolean;
};

function fail(message: string): never {
  throw new Error(message);
}

function assertOk<T>(data: T | null, error: { message: string } | null, fallback: string): T {
  if (error) throw new Error(error.message || fallback);
  if (data === null || data === undefined) fail(fallback);
  return data;
}

function iso(value: string | Date): string {
  return typeof value === "string" ? value : value.toISOString();
}

async function applyCloudDelta(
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
  const ing = assertOk(data as { id: number; stock_qty: number | null } | null, error, "Ingrediente no encontrado");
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

async function cloudMenuPlan(
  recipes: EventInput["recipes"],
  allowShort: boolean,
): Promise<ReturnType<typeof planMenuConsumption>> {
  const db = getSupabase();
  const recipeIds = [...new Set(recipes.map((row) => row.recipeId))];
  if (!recipeIds.length) return [];
  const { data: recipeRows, error: recipeErr } = await db
    .from("recipes")
    .select("id, yield_portions")
    .in("id", recipeIds);
  if (recipeErr) throw new Error(recipeErr.message);
  const { data: links, error: linkErr } = await db
    .from("recipe_ingredients")
    .select("recipe_id, ingredient_id, quantity")
    .in("recipe_id", recipeIds);
  if (linkErr) throw new Error(linkErr.message);
  const linkRows = (links as Array<{ recipe_id: number; ingredient_id: number; quantity: number }> | null) ?? [];
  const ingredientIds = [...new Set(linkRows.map((link) => link.ingredient_id))];
  const { data: cats, error: catErr } = ingredientIds.length
    ? await db.from("ingredients").select("id, name, unit, stock_qty").in("id", ingredientIds)
    : { data: [] as Array<{ id: number; name: string; unit: IngredientUnit; stock_qty: number | null }>, error: null };
  if (catErr) throw new Error(catErr.message);
  const catalog = (cats as Array<{ id: number; name: string; unit: IngredientUnit; stock_qty: number | null }> | null) ?? [];
  const yields = new Map(
    ((recipeRows as Array<{ id: number; yield_portions: number }> | null) ?? []).map((row) => [
      row.id,
      row.yield_portions,
    ]),
  );
  const needs: Array<{ ingredientId: number; name: string; unit: IngredientUnit; quantity: number }> = [];
  for (const row of recipes) {
    const scale = row.portions / Math.max(yields.get(row.recipeId) ?? 1, 1);
    for (const link of linkRows.filter((item) => item.recipe_id === row.recipeId)) {
      const cat = catalog.find((item) => item.id === link.ingredient_id);
      if (!cat) continue;
      needs.push({
        ingredientId: cat.id,
        name: cat.name,
        unit: cat.unit,
        quantity: roundQty(link.quantity * scale),
      });
    }
  }
  const lines = planMenuConsumption(
    needs,
    new Map(catalog.map((cat) => [cat.id, { stockQty: cat.stock_qty ?? 0, unit: cat.unit, name: cat.name }])),
  );
  if (lines.some((line) => line.short > 0) && !allowShort) fail(stockShortMessage(lines));
  return lines;
}

async function applyCloudMenu(eventId: number, lines: ReturnType<typeof planMenuConsumption>): Promise<void> {
  for (const line of lines) {
    if (line.deduct <= 0) continue;
    await applyCloudDelta(line.ingredientId, -line.deduct, "consumo", {
      note: "Consumo del menú",
      eventId,
    });
  }
}

async function logCloudMovement(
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

async function syncEventFromQuote(eventId: number, quoteStatus: QuoteStatus) {
  const db = getSupabase();
  const { data, error } = await db
    .from("events")
    .select("id, status")
    .eq("id", eventId)
    .maybeSingle();
  const ev = data as { id: number; status: EventStatus } | null;
  if (error || !ev) return;
  const next = eventStatusAfterQuote(ev.status, quoteStatus);
  if (next === ev.status) return;
  const { error: upd } = await db
    .from("events")
    .update({ status: next, updated_at: new Date().toISOString() })
    .eq("id", ev.id);
  if (upd) throw new Error(upd.message);
}

function mapPaymentRow(row: QuotePaymentRow): QuotePayment {
  return {
    id: row.id,
    amount: row.amount,
    paidAt: iso(row.paid_at),
    method: row.method,
    notes: row.notes,
  };
}

async function loadPayments(quoteIds: number[]): Promise<Map<number, QuotePayment[]>> {
  const map = new Map<number, QuotePayment[]>();
  for (const id of quoteIds) map.set(id, []);
  if (!quoteIds.length) return map;
  const { data, error } = await getSupabase()
    .from("quote_payments")
    .select("*")
    .in("quote_id", quoteIds);
  if (error) throw new Error(error.message);
  for (const row of (data as QuotePaymentRow[] | null) ?? []) {
    const list = map.get(row.quote_id);
    if (list) list.push(mapPaymentRow(row));
  }
  for (const list of map.values()) list.sort((a, b) => a.paidAt.localeCompare(b.paidAt));
  return map;
}

async function replaceCloudPayments(quoteId: number, body: QuoteInput): Promise<number> {
  const db = getSupabase();
  const parsed = paymentsFromQuoteInput(body);
  const { error: delErr } = await db.from("quote_payments").delete().eq("quote_id", quoteId);
  if (delErr) throw new Error(delErr.message);
  if (parsed.length) {
    const { error: insErr } = await db.from("quote_payments").insert(
      parsed.map((p) => ({
        quote_id: quoteId,
        amount: p.amount,
        paid_at: p.paidAt,
        method: p.method,
        notes: p.notes ?? null,
      })),
    );
    if (insErr) throw new Error(insErr.message);
  }
  const deposit = sumPayments(parsed);
  const { error: updErr } = await db
    .from("quotes")
    .update({ deposit_amount: deposit, updated_at: new Date().toISOString() })
    .eq("id", quoteId);
  if (updErr) throw new Error(updErr.message);
  return deposit;
}

async function rpcJson<T>(fn: string, args: Record<string, unknown> = {}): Promise<T> {
  const { data, error } = await getSupabase().rpc(fn, args);
  if (error) fail(error.message);
  return data as T;
}

function toPublicUser(row: { id: number; email: string; name: string; role?: string | null }): AuthUser {
  return { id: row.id, email: row.email, name: row.name, role: normalizeRole(row.role) };
}

function mapClient(row: ClientRow): Client {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    company: row.company,
    notes: row.notes,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapSupplier(row: SupplierRow): Supplier {
  return {
    id: row.id,
    name: row.name,
    contactName: row.contact_name,
    phone: row.phone,
    email: row.email,
    notes: row.notes,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
  };
}

function mapIngredient(
  row: IngredientRow,
  supplierName?: string | null,
  priceHistory: Ingredient["priceHistory"] = [],
): Ingredient {
  return {
    id: row.id,
    name: row.name,
    unit: row.unit,
    supplierId: row.supplier_id,
    unitPrice: row.unit_price,
    stockQty: row.stock_qty ?? 0,
    minStock: row.min_stock ?? 0,
    supplierName: supplierName ?? null,
    createdAt: iso(row.created_at),
    updatedAt: iso(row.updated_at),
    priceHistory,
  };
}

function quoteMeta(q: QuoteRow) {
  return {
    version: q.version ?? 1,
    parentQuoteId: q.parent_quote_id ?? null,
    publicToken: q.public_token ?? null,
    dueDate: q.due_date ? iso(q.due_date) : null,
    validUntil: q.valid_until ? iso(q.valid_until) : null,
    lastContactedAt: q.last_contacted_at ? iso(q.last_contacted_at) : null,
  };
}

async function loadRecipe(id: number): Promise<Recipe> {
  const db = getSupabase();
  const { data: row, error } = await db.from("recipes").select("*").eq("id", id).maybeSingle();
  const recipe = assertOk(row as RecipeRow | null, error, "Receta no encontrada");

  const { data: links, error: linkErr } = await db
    .from("recipe_ingredients")
    .select("*")
    .eq("recipe_id", id);
  if (linkErr) throw new Error(linkErr.message);

  const ingredientIds = (links as RecipeIngredientRow[]).map((l) => l.ingredient_id);
  const { data: ings } = ingredientIds.length
    ? await db.from("ingredients").select("*").in("id", ingredientIds)
    : { data: [] as IngredientRow[] };
  const byId = new Map((ings as IngredientRow[] | null)?.map((i) => [i.id, i]) ?? []);

  return {
    id: recipe.id,
    name: recipe.name,
    yieldPortions: recipe.yield_portions,
    category: recipe.category,
    suitableServices: recipe.suitable_services ?? [],
    instructions: recipe.instructions,
    estimatedCost: recipe.estimated_cost,
    imageUrl: recipe.image_url ?? null,
    allergenTags: parseDietaryTags(recipe.allergen_tags),
    ingredients: (links as RecipeIngredientRow[]).map((l) => {
      const cat = byId.get(l.ingredient_id);
      return {
        id: l.id,
        ingredientId: l.ingredient_id,
        quantity: l.quantity,
        name: cat?.name ?? "—",
        unit: (cat?.unit ?? "unidad") as IngredientUnit,
      };
    }),
    createdAt: iso(recipe.created_at),
    updatedAt: iso(recipe.updated_at),
  };
}

async function readinessMap(rows: EventRow[]): Promise<Map<number, EventReadiness>> {
  const map = new Map<number, EventReadiness>();
  if (!rows.length) return map;
  const db = getSupabase();
  const ids = rows.map((row) => row.id);
  const [{ data: recipes }, { data: lists }] = await Promise.all([
    db.from("event_recipes").select("event_id").in("event_id", ids),
    db.from("shopping_lists").select("id, event_id").in("event_id", ids),
  ]);
  const recipeCount = new Map<number, number>();
  for (const row of (recipes as Array<{ event_id: number }> | null) ?? []) {
    recipeCount.set(row.event_id, (recipeCount.get(row.event_id) ?? 0) + 1);
  }
  const listRows = (lists as Array<{ id: number; event_id: number }> | null) ?? [];
  const listByEvent = new Map(listRows.map((row) => [row.event_id, row.id]));
  const listIds = listRows.map((row) => row.id);
  const { data: items } = listIds.length
    ? await db.from("shopping_list_items").select("shopping_list_id, purchased").in("shopping_list_id", listIds)
    : { data: [] as Array<{ shopping_list_id: number; purchased: boolean }> };
  const itemStats = new Map<number, { total: number; purchased: number }>();
  for (const item of (items as Array<{ shopping_list_id: number; purchased: boolean }> | null) ?? []) {
    const stat = itemStats.get(item.shopping_list_id) ?? { total: 0, purchased: 0 };
    stat.total += 1;
    if (item.purchased) stat.purchased += 1;
    itemStats.set(item.shopping_list_id, stat);
  }
  for (const row of rows) {
    const listId = listByEvent.get(row.id);
    const stat = listId != null ? itemStats.get(listId) : undefined;
    map.set(
      row.id,
      buildReadiness({
        recipeCount: recipeCount.get(row.id) ?? 0,
        packing: row.packing_items,
        purchased: stat?.purchased ?? 0,
        shoppingItemCount: stat?.total ?? 0,
        listExists: listId != null,
      }),
    );
  }
  return map;
}

async function loadEventDetail(id: number): Promise<EventDetail> {
  const db = getSupabase();
  const { data: row, error } = await db.from("events").select("*").eq("id", id).maybeSingle();
  const ev = assertOk(row as EventRow | null, error, "Evento no encontrado");

  const [{ data: client }, { data: services }, { data: recipes }] = await Promise.all([
    db.from("clients").select("name").eq("id", ev.client_id).maybeSingle(),
    db.from("event_services").select("service_type").eq("event_id", id),
    db.from("event_recipes").select("*").eq("event_id", id),
  ]);

  const recipeIds = ((recipes as Array<{ recipe_id: number }> | null) ?? []).map((r) => r.recipe_id);
  const { data: recipeRows } = recipeIds.length
    ? await db.from("recipes").select("id, name").in("id", recipeIds)
    : { data: [] as Array<{ id: number; name: string }> };
  const nameById = new Map((recipeRows ?? []).map((r) => [r.id, r.name]));
  const readiness = (await readinessMap([ev])).get(ev.id) ?? buildReadiness({
    recipeCount: 0,
    packing: ev.packing_items,
    purchased: 0,
    shoppingItemCount: 0,
    listExists: false,
  });

  return {
    id: ev.id,
    clientId: ev.client_id,
    title: ev.title,
    eventDate: iso(ev.event_date),
    location: ev.location,
    attendees: ev.attendees,
    status: ev.status,
    estimatedCost: ev.estimated_cost,
    clientName: (client as { name: string } | null)?.name ?? "—",
    services: ((services as Array<{ service_type: ServiceType }> | null) ?? []).map(
      (s) => s.service_type,
    ),
    dietaryRestrictions: ev.dietary_restrictions,
    dietaryTags: parseDietaryTags(ev.dietary_tags),
    setupTime: ev.setup_time ?? null,
    serviceTime: ev.service_time ?? null,
    readiness,
    endTime: ev.end_time ?? null,
    venueContact: ev.venue_contact ?? null,
    venuePhone: ev.venue_phone ?? null,
    packingItems: parsePackingItems(ev.packing_items).length
      ? parsePackingItems(ev.packing_items)
      : defaultPackingItems(),
    expenses: parseExpenses(ev.expenses),
    staff: parseStaff(ev.staff),
    notes: ev.notes,
    stockConsumed: Boolean(ev.stock_consumed),
    recipes: ((recipes as Array<{
      id: number;
      recipe_id: number;
      service_type: ServiceType;
      portions: number;
    }> | null) ?? []).map((r) => ({
      id: r.id,
      recipeId: r.recipe_id,
      serviceType: r.service_type,
      portions: r.portions,
      recipeName: nameById.get(r.recipe_id) ?? "—",
    })),
    createdAt: iso(ev.created_at),
    updatedAt: iso(ev.updated_at),
  };
}

async function replaceEventChildren(
  eventId: number,
  services: ServiceType[],
  recipes: EventInput["recipes"],
): Promise<void> {
  const db = getSupabase();
  await db.from("event_services").delete().eq("event_id", eventId);
  await db.from("event_recipes").delete().eq("event_id", eventId);
  if (services.length) {
    const { error } = await db.from("event_services").insert(
      services.map((service_type) => ({ event_id: eventId, service_type })),
    );
    if (error) throw new Error(error.message);
  }
  if (recipes.length) {
    const { error } = await db.from("event_recipes").insert(
      recipes.map((r) => ({
        event_id: eventId,
        recipe_id: r.recipeId,
        service_type: r.serviceType,
        portions: r.portions,
      })),
    );
    if (error) throw new Error(error.message);
  }
}

async function replaceRecipeIngredients(
  recipeId: number,
  ingredients: RecipeInput["ingredients"],
): Promise<void> {
  const db = getSupabase();
  await db.from("recipe_ingredients").delete().eq("recipe_id", recipeId);
  if (!ingredients.length) return;
  const { error } = await db.from("recipe_ingredients").insert(
    ingredients.map((i) => ({
      recipe_id: recipeId,
      ingredient_id: i.ingredientId,
      quantity: i.quantity,
    })),
  );
  if (error) throw new Error(error.message);
}

async function loadShoppingList(list: ShoppingListRow): Promise<ShoppingList> {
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

async function loadCloudOrders(eventId?: number): Promise<PurchaseOrder[]> {
  const db = getSupabase();
  let query = db.from("purchase_orders").select("*").order("ordered_at", { ascending: false });
  if (eventId) query = query.eq("event_id", eventId);
  const { data, error } = await query;
  const orders = assertOk(data as Array<{
    id: number;
    supplier_id: number | null;
    event_id: number | null;
    status: PurchaseOrderStatus;
    invoice_number: string | null;
    invoice_total: number | null;
    notes: string | null;
    ordered_at: string;
    received_at: string | null;
  }> | null, error, "No se pudieron cargar las órdenes");
  if (!orders.length) return [];
  const ids = orders.map((order) => order.id);
  const { data: itemData, error: itemErr } = await db
    .from("purchase_order_items")
    .select("*")
    .in("purchase_order_id", ids);
  const itemRows = assertOk(itemData as Array<{
    id: number;
    purchase_order_id: number;
    ingredient_id: number;
    quantity: number;
    unit: IngredientUnit;
    unit_price: number;
    received_qty: number;
  }> | null, itemErr, "No se pudieron cargar los ítems");
  const ingredientIds = [...new Set(itemRows.map((item) => item.ingredient_id))];
  const supplierIds = [...new Set(orders.map((order) => order.supplier_id).filter((id): id is number => id != null))];
  const eventIds = [...new Set(orders.map((order) => order.event_id).filter((id): id is number => id != null))];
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

async function loadCloudMovements(ingredientId?: number): Promise<StockMovement[]> {
  const db = getSupabase();
  let query = db.from("stock_movements").select("*").order("created_at", { ascending: false }).limit(50);
  if (ingredientId) query = query.eq("ingredient_id", ingredientId);
  const { data, error } = await query;
  const rows = assertOk(data as Array<{
    id: number;
    ingredient_id: number;
    qty: number;
    kind: StockMovementKind;
    note: string | null;
    event_id: number | null;
    purchase_order_id: number | null;
    created_at: string;
  }> | null, error, "No se pudieron cargar los movimientos");
  if (!rows.length) return [];
  const ingredientIds = [...new Set(rows.map((row) => row.ingredient_id))];
  const eventIds = [...new Set(rows.map((row) => row.event_id).filter((id): id is number => id != null))];
  const [{ data: ingData }, { data: eventData }] = await Promise.all([
    db.from("ingredients").select("id, name, unit").in("id", ingredientIds),
    eventIds.length
      ? db.from("events").select("id, title").in("id", eventIds)
      : Promise.resolve({ data: [] as Array<{ id: number; title: string }> }),
  ]);
  const ings = new Map(
    (ingData as Array<{ id: number; name: string; unit: IngredientUnit }> | null ?? []).map((row) => [row.id, row]),
  );
  const titles = new Map((eventData ?? []).map((row) => [row.id, row.title]));
  return rows.map((row) => mapCloudMovement(row, ings, titles));
}

type CloudMovementRow = {
  id: number;
  ingredient_id: number;
  qty: number;
  kind: StockMovementKind;
  note: string | null;
  event_id: number | null;
  purchase_order_id: number | null;
  created_at: string;
};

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

async function listAllCloudMovements(): Promise<StockMovement[]> {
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
  if (!rows.length) return [];
  const ingredientIds = [...new Set(rows.map((row) => row.ingredient_id))];
  const eventIds = [...new Set(rows.map((row) => row.event_id).filter((id): id is number => id != null))];
  const [{ data: ingData }, { data: eventData }] = await Promise.all([
    db.from("ingredients").select("id, name, unit").in("id", ingredientIds),
    eventIds.length
      ? db.from("events").select("id, title").in("id", eventIds)
      : Promise.resolve({ data: [] as Array<{ id: number; title: string }> }),
  ]);
  const ings = new Map(
    (ingData as Array<{ id: number; name: string; unit: IngredientUnit }> | null ?? []).map((row) => [row.id, row]),
  );
  const titles = new Map((eventData ?? []).map((row) => [row.id, row.title]));
  return rows.map((row) => mapCloudMovement(row, ings, titles));
}

async function listCloudShoppingLists(): Promise<ShoppingList[]> {
  const db = getSupabase();
  const page = 1000;
  const lists: ShoppingListRow[] = [];
  for (let from = 0; ; from += page) {
    const { data, error } = await db.from("shopping_lists").select("*").range(from, from + page - 1);
    if (error) throw new Error(error.message);
    const batch = (data as ShoppingListRow[] | null) ?? [];
    lists.push(...batch);
    if (batch.length < page) break;
  }
  const out: ShoppingList[] = [];
  for (const list of lists) out.push(await loadShoppingList(list));
  return out;
}

export const cloud = {
  health: async () => {
    const db = getSupabase();
    const { error } = await db.from("clients").select("id").limit(1);
    return { ok: true, db: !error };
  },

  async isEmpty(): Promise<boolean> {
    const db = getSupabase();
    const [{ count: c }, { count: e }, { count: r }] = await Promise.all([
      db.from("clients").select("*", { count: "exact", head: true }),
      db.from("events").select("*", { count: "exact", head: true }),
      db.from("recipes").select("*", { count: "exact", head: true }),
    ]);
    return (c ?? 0) === 0 && (e ?? 0) === 0 && (r ?? 0) === 0;
  },

  async clearAll(): Promise<{ ok: boolean }> {
    const db = getSupabase();
    // Orden seguro por FKs
    await db.from("shopping_list_items").delete().neq("id", 0);
    await db.from("shopping_lists").delete().neq("id", 0);
    await db.from("quotes").delete().neq("id", 0);
    await db.from("event_recipes").delete().neq("id", 0);
    await db.from("event_services").delete().neq("id", 0);
    await db.from("events").delete().neq("id", 0);
    await db.from("recipe_ingredients").delete().neq("id", 0);
    await db.from("recipes").delete().neq("id", 0);
    await db.from("ingredients").delete().neq("id", 0);
    await db.from("suppliers").delete().neq("id", 0);
    await db.from("clients").delete().neq("id", 0);
    return { ok: true };
  },

  async dashboard(): Promise<Dashboard> {
    const db = getSupabase();
    const now = new Date();
    const in14 = new Date(now.getTime() + 14 * 24 * 60 * 60 * 1000);

    const [
      { count: clients },
      { count: recipes },
      { count: events },
      { count: quotes },
      { count: pendingShoppingLists },
      { data: upcomingRows },
    ] = await Promise.all([
      db.from("clients").select("*", { count: "exact", head: true }),
      db.from("recipes").select("*", { count: "exact", head: true }),
      db.from("events").select("*", { count: "exact", head: true }),
      db.from("quotes").select("*", { count: "exact", head: true }),
      db.from("shopping_lists").select("*", { count: "exact", head: true }).eq("status", "pendiente"),
      db
        .from("events")
        .select("*")
        .gte("event_date", now.toISOString())
        .lt("event_date", in14.toISOString())
        .neq("status", "cancelado")
        .order("event_date", { ascending: true })
        .limit(10),
    ]);

    const upcomingEv = (upcomingRows as EventRow[] | null) ?? [];
    const clientIds = [...new Set(upcomingEv.map((e) => e.client_id))];
    const { data: clientRows } = clientIds.length
      ? await db.from("clients").select("id, name").in("id", clientIds)
      : { data: [] as Array<{ id: number; name: string }> };
    const clientName = new Map((clientRows ?? []).map((c) => [c.id, c.name]));

    const upcoming = upcomingEv.map((e) => ({
      id: e.id,
      title: e.title,
      eventDate: iso(e.event_date),
      attendees: e.attendees,
      status: e.status,
      clientId: e.client_id,
      clientName: clientName.get(e.client_id) ?? "—",
    }));

    return {
      counts: {
        clients: clients ?? 0,
        recipes: recipes ?? 0,
        events: events ?? 0,
        quotes: quotes ?? 0,
        pendingShoppingLists: pendingShoppingLists ?? 0,
      },
      upcoming,
      alerts: {
        confirmedSoon: upcoming.filter((e) => e.status === "confirmado").length,
        needsAttention: upcoming.filter((e) => e.status === "borrador" || e.status === "cotizado")
          .length,
      },
    };
  },

  async listClients(): Promise<Client[]> {
    const { data, error } = await getSupabase().from("clients").select("*").order("name");
    return assertOk(data as ClientRow[] | null, error, "No se pudieron cargar clientes").map(
      mapClient,
    );
  },

  async getClient(id: number): Promise<Client> {
    const { data, error } = await getSupabase()
      .from("clients")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    return mapClient(assertOk(data as ClientRow | null, error, "Cliente no encontrado"));
  },

  async createClient(body: ClientInput): Promise<Client> {
    const { data, error } = await getSupabase()
      .from("clients")
      .insert({
        name: body.name,
        phone: body.phone ?? null,
        email: body.email ?? null,
        company: body.company ?? null,
        notes: body.notes ?? null,
      })
      .select("*")
      .single();
    return mapClient(assertOk(data as ClientRow | null, error, "No se pudo crear el cliente"));
  },

  async updateClient(id: number, body: ClientInput): Promise<Client> {
    const { data, error } = await getSupabase()
      .from("clients")
      .update({
        name: body.name,
        phone: body.phone ?? null,
        email: body.email ?? null,
        company: body.company ?? null,
        notes: body.notes ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single();
    return mapClient(assertOk(data as ClientRow | null, error, "Cliente no encontrado"));
  },

  async deleteClient(id: number): Promise<{ ok: boolean }> {
    const { count } = await getSupabase()
      .from("events")
      .select("*", { count: "exact", head: true })
      .eq("client_id", id);
    if ((count ?? 0) > 0) fail("No se puede eliminar: el cliente tiene eventos");
    const { error } = await getSupabase().from("clients").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return { ok: true };
  },

  async listSuppliers(): Promise<Supplier[]> {
    const { data, error } = await getSupabase().from("suppliers").select("*").order("name");
    return assertOk(data as SupplierRow[] | null, error, "No se pudieron cargar proveedores").map(
      mapSupplier,
    );
  },

  async createSupplier(body: SupplierInput): Promise<Supplier> {
    const { data, error } = await getSupabase()
      .from("suppliers")
      .insert({
        name: body.name,
        contact_name: body.contactName ?? null,
        phone: body.phone ?? null,
        email: body.email ?? null,
        notes: body.notes ?? null,
      })
      .select("*")
      .single();
    return mapSupplier(assertOk(data as SupplierRow | null, error, "No se pudo crear el proveedor"));
  },

  async updateSupplier(id: number, body: SupplierInput): Promise<Supplier> {
    const { data, error } = await getSupabase()
      .from("suppliers")
      .update({
        name: body.name,
        contact_name: body.contactName ?? null,
        phone: body.phone ?? null,
        email: body.email ?? null,
        notes: body.notes ?? null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single();
    return mapSupplier(assertOk(data as SupplierRow | null, error, "Proveedor no encontrado"));
  },

  async deleteSupplier(id: number): Promise<{ ok: boolean }> {
    await getSupabase().from("ingredients").update({ supplier_id: null }).eq("supplier_id", id);
    const { error } = await getSupabase().from("suppliers").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return { ok: true };
  },

  async listIngredients(): Promise<Ingredient[]> {
    const db = getSupabase();
    const { data, error } = await db.from("ingredients").select("*").order("name");
    const rows = assertOk(data as IngredientRow[] | null, error, "No se pudieron cargar ingredientes");
    const supplierIds = [
      ...new Set(rows.map((r) => r.supplier_id).filter((id): id is number => id != null)),
    ];
    const [{ data: suppliers }, { data: prices }] = await Promise.all([
      supplierIds.length
        ? db.from("suppliers").select("id, name").in("id", supplierIds)
        : Promise.resolve({ data: [] as Array<{ id: number; name: string }> }),
      db.from("ingredient_prices").select("id, ingredient_id, unit_price, recorded_at"),
    ]);
    const names = new Map((suppliers ?? []).map((s) => [s.id, s.name]));
    const history = new Map<number, NonNullable<Ingredient["priceHistory"]>>();
    for (const p of (prices as Array<{
      id: number;
      ingredient_id: number;
      unit_price: number;
      recorded_at: string;
    }> | null) ?? []) {
      const list = history.get(p.ingredient_id) ?? [];
      list.push({ id: p.id, unitPrice: p.unit_price, recordedAt: iso(p.recorded_at) });
      history.set(p.ingredient_id, list);
    }
    for (const list of history.values()) list.sort((a, b) => a.recordedAt.localeCompare(b.recordedAt));
    return rows.map((r) =>
      mapIngredient(r, r.supplier_id ? names.get(r.supplier_id) : null, history.get(r.id) ?? []),
    );
  },

  async createIngredient(body: IngredientInput): Promise<Ingredient> {
    const { data, error } = await getSupabase()
      .from("ingredients")
      .insert({
        name: body.name,
        unit: body.unit,
        supplier_id: body.supplierId ?? null,
        unit_price: body.unitPrice ?? null,
        stock_qty: 0,
        min_stock: Math.max(0, body.minStock ?? 0),
      })
      .select("*")
      .single();
    const row = assertOk(data as IngredientRow | null, error, "No se pudo crear el ingrediente");
    const initial = Math.max(0, body.stockQty ?? 0);
    if (initial > 0) {
      await applyCloudDelta(row.id, initial, "entrada", { note: "Stock inicial" });
      row.stock_qty = initial;
    }
    let supplierName: string | null = null;
    if (row.supplier_id) {
      const { data: s } = await getSupabase()
        .from("suppliers")
        .select("name")
        .eq("id", row.supplier_id)
        .maybeSingle();
      supplierName = (s as { name: string } | null)?.name ?? null;
    }
    return mapIngredient(row, supplierName);
  },

  async updateIngredient(id: number, body: IngredientInput): Promise<Ingredient> {
    const db = getSupabase();
    const { data: current, error: curErr } = await db
      .from("ingredients")
      .select("*")
      .eq("id", id)
      .maybeSingle();
    const prev = assertOk(current as IngredientRow | null, curErr, "Ingrediente no encontrado");
    const nextPrice = body.unitPrice ?? null;
    if (nextPrice != null && nextPrice !== (prev.unit_price ?? null)) {
      const { error: histErr } = await db.from("ingredient_prices").insert({
        ingredient_id: id,
        unit_price: nextPrice,
      });
      if (histErr) throw new Error(histErr.message);
    }
    const { data, error } = await db
      .from("ingredients")
      .update({
        name: body.name,
        unit: body.unit,
        supplier_id: body.supplierId ?? null,
        unit_price: nextPrice,
        stock_qty: Math.max(0, body.stockQty ?? prev.stock_qty ?? 0),
        min_stock: Math.max(0, body.minStock ?? prev.min_stock ?? 0),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single();
    const row = assertOk(data as IngredientRow | null, error, "Ingrediente no encontrado");
    const stockDelta = roundQty((row.stock_qty ?? 0) - (prev.stock_qty ?? 0));
    if (stockDelta !== 0) {
      await logCloudMovement(id, stockDelta, "ajuste", { note: "Ajuste desde el catálogo" });
    }
    let supplierName: string | null = null;
    if (row.supplier_id) {
      const { data: s } = await db.from("suppliers").select("name").eq("id", row.supplier_id).maybeSingle();
      supplierName = (s as { name: string } | null)?.name ?? null;
    }
    const { data: prices } = await db
      .from("ingredient_prices")
      .select("id, unit_price, recorded_at")
      .eq("ingredient_id", id)
      .order("recorded_at");
    return mapIngredient(
      row,
      supplierName,
      ((prices as Array<{ id: number; unit_price: number; recorded_at: string }> | null) ?? []).map((p) => ({
        id: p.id,
        unitPrice: p.unit_price,
        recordedAt: iso(p.recorded_at),
      })),
    );
  },

  async deleteIngredient(id: number): Promise<{ ok: boolean }> {
    const { count } = await getSupabase()
      .from("recipe_ingredients")
      .select("*", { count: "exact", head: true })
      .eq("ingredient_id", id);
    if ((count ?? 0) > 0) {
      fail("No se puede eliminar: el ingrediente está en uso en recetas o listas");
    }
    const { error } = await getSupabase().from("ingredients").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return { ok: true };
  },

  async listRecipes(): Promise<Recipe[]> {
    const { data, error } = await getSupabase().from("recipes").select("id").order("name");
    const ids = assertOk(data as Array<{ id: number }> | null, error, "No se pudieron cargar recetas");
    return Promise.all(ids.map((r) => loadRecipe(r.id)));
  },

  getRecipe: (id: number) => loadRecipe(id),

  async createRecipe(body: RecipeInput): Promise<Recipe> {
    const category = body.category?.startsWith("svc:") ? null : body.category ?? null;
    const { data, error } = await getSupabase()
      .from("recipes")
      .insert({
        name: body.name,
        yield_portions: body.yieldPortions,
        category,
        suitable_services: body.suitableServices ?? [],
        instructions: body.instructions ?? null,
        estimated_cost: body.estimatedCost ?? null,
        image_url: body.imageUrl ?? null,
        allergen_tags: parseDietaryTags(body.allergenTags),
      })
      .select("*")
      .single();
    const row = assertOk(data as RecipeRow | null, error, "No se pudo crear la receta");
    await replaceRecipeIngredients(row.id, body.ingredients);
    return loadRecipe(row.id);
  },

  async updateRecipe(id: number, body: RecipeInput): Promise<Recipe> {
    const category = body.category?.startsWith("svc:") ? null : body.category ?? null;
    const { data, error } = await getSupabase()
      .from("recipes")
      .update({
        name: body.name,
        yield_portions: body.yieldPortions,
        category,
        suitable_services: body.suitableServices ?? [],
        instructions: body.instructions ?? null,
        estimated_cost: body.estimatedCost ?? null,
        image_url: body.imageUrl ?? null,
        allergen_tags: parseDietaryTags(body.allergenTags),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single();
    assertOk(data as RecipeRow | null, error, "Receta no encontrada");
    await replaceRecipeIngredients(id, body.ingredients);
    return loadRecipe(id);
  },

  async deleteRecipe(id: number): Promise<{ ok: boolean }> {
    const { count } = await getSupabase()
      .from("event_recipes")
      .select("*", { count: "exact", head: true })
      .eq("recipe_id", id);
    if ((count ?? 0) > 0) fail("No se puede eliminar: la receta está en uso en eventos");
    const { error } = await getSupabase().from("recipes").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return { ok: true };
  },

  async listEvents(): Promise<EventSummary[]> {
    const db = getSupabase();
    const { data, error } = await db.from("events").select("*").order("event_date", {
      ascending: false,
    });
    const rows = assertOk(data as EventRow[] | null, error, "No se pudieron cargar eventos");
    if (!rows.length) return [];

    const ids = rows.map((r) => r.id);
    const clientIds = [...new Set(rows.map((r) => r.client_id))];
    const [{ data: clients }, { data: services }, readiness] = await Promise.all([
      db.from("clients").select("id, name").in("id", clientIds),
      db.from("event_services").select("event_id, service_type").in("event_id", ids),
      readinessMap(rows),
    ]);
    const clientName = new Map((clients ?? []).map((c) => [c.id as number, c.name as string]));
    const servicesByEvent = new Map<number, ServiceType[]>();
    for (const s of (services as Array<{ event_id: number; service_type: ServiceType }> | null) ??
      []) {
      const list = servicesByEvent.get(s.event_id) ?? [];
      list.push(s.service_type);
      servicesByEvent.set(s.event_id, list);
    }

    return rows.map((ev) => ({
      id: ev.id,
      clientId: ev.client_id,
      title: ev.title,
      eventDate: iso(ev.event_date),
      location: ev.location,
      attendees: ev.attendees,
      status: ev.status,
      estimatedCost: ev.estimated_cost,
      clientName: clientName.get(ev.client_id) ?? "—",
      services: servicesByEvent.get(ev.id) ?? [],
      setupTime: ev.setup_time ?? null,
      serviceTime: ev.service_time ?? null,
      readiness: readiness.get(ev.id) ?? buildReadiness({
        recipeCount: 0,
        packing: ev.packing_items,
        purchased: 0,
        shoppingItemCount: 0,
        listExists: false,
      }),
    }));
  },

  getEvent: (id: number) => loadEventDetail(id),

  async createEvent(body: EventInput): Promise<EventDetail> {
    const db = getSupabase();
    const { data: client } = await db
      .from("clients")
      .select("id")
      .eq("id", body.clientId)
      .maybeSingle();
    if (!client) fail("Debes elegir un cliente");
    const entering = shouldConsumeMenu("borrador", body.status, false);
    const lines = entering ? await cloudMenuPlan(body.recipes, Boolean(body.allowShortStock)) : [];

    const { data, error } = await db
      .from("events")
      .insert({
        client_id: body.clientId,
        title: body.title,
        event_date: body.eventDate,
        location: body.location ?? null,
        attendees: body.attendees,
        status: body.status,
        dietary_restrictions: body.dietaryRestrictions ?? null,
        dietary_tags: parseDietaryTags(body.dietaryTags),
        setup_time: parseTimeHm(body.setupTime),
        service_time: parseTimeHm(body.serviceTime),
        end_time: parseTimeHm(body.endTime),
        venue_contact: body.venueContact ?? null,
        venue_phone: body.venuePhone ?? null,
        packing_items: parsePackingItems(body.packingItems).length
          ? parsePackingItems(body.packingItems)
          : defaultPackingItems(),
        expenses: parseExpenses(body.expenses),
        staff: parseStaff(body.staff),
        notes: body.notes ?? null,
        estimated_cost: body.estimatedCost ?? null,
        stock_consumed: entering,
      })
      .select("*")
      .single();
    const row = assertOk(data as EventRow | null, error, "No se pudo crear el evento");
    await replaceEventChildren(row.id, body.services, body.recipes);
    if (entering) await applyCloudMenu(row.id, lines);
    return loadEventDetail(row.id);
  },

  async updateEvent(id: number, body: EventInput): Promise<EventDetail> {
    const db = getSupabase();
    const { data: current, error: currentErr } = await db
      .from("events")
      .select("status, stock_consumed")
      .eq("id", id)
      .maybeSingle();
    const previous = assertOk(
      current as { status: EventStatus; stock_consumed: boolean | null } | null,
      currentErr,
      "Evento no encontrado",
    );
    const entering = shouldConsumeMenu(previous.status, body.status, Boolean(previous.stock_consumed));
    const lines = entering ? await cloudMenuPlan(body.recipes, Boolean(body.allowShortStock)) : [];
    if (entering) await applyCloudMenu(id, lines);
    const { data, error } = await db
      .from("events")
      .update({
        client_id: body.clientId,
        title: body.title,
        event_date: body.eventDate,
        location: body.location ?? null,
        attendees: body.attendees,
        status: body.status,
        dietary_restrictions: body.dietaryRestrictions ?? null,
        dietary_tags: parseDietaryTags(body.dietaryTags),
        setup_time: parseTimeHm(body.setupTime),
        service_time: parseTimeHm(body.serviceTime),
        end_time: parseTimeHm(body.endTime),
        venue_contact: body.venueContact ?? null,
        venue_phone: body.venuePhone ?? null,
        packing_items: parsePackingItems(body.packingItems).length
          ? parsePackingItems(body.packingItems)
          : defaultPackingItems(),
        expenses: parseExpenses(body.expenses),
        staff: parseStaff(body.staff),
        notes: body.notes ?? null,
        estimated_cost: body.estimatedCost ?? null,
        stock_consumed: entering ? true : Boolean(previous.stock_consumed),
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .select("*")
      .single();
    assertOk(data as EventRow | null, error, "Evento no encontrado");
    await replaceEventChildren(id, body.services, body.recipes);
    return loadEventDetail(id);
  },

  async deleteEvent(id: number): Promise<{ ok: boolean }> {
    const { error } = await getSupabase().from("events").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return { ok: true };
  },

  async getShoppingList(eventId: number, regenerate = false): Promise<ShoppingList> {
    const db = getSupabase();
    const { data: existing } = await db
      .from("shopping_lists")
      .select("*")
      .eq("event_id", eventId)
      .maybeSingle();

    if (existing && !regenerate) {
      return loadShoppingList(existing as ShoppingListRow);
    }

    const detail = await loadEventDetail(eventId);
    const stockById = new Map<number, { qty: number; unit: IngredientUnit }>();
    const recipesForShopping = await Promise.all(
      detail.recipes.map(async (er) => {
        const recipe = await loadRecipe(er.recipeId);
        const ingredientIds = recipe.ingredients.map((i) => i.ingredientId);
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
        const byId = new Map(((ings as IngredientRow[] | null) ?? []).map((i) => [i.id, i]));
        for (const [id, row] of byId) {
          stockById.set(id, { qty: row.stock_qty ?? 0, unit: row.unit });
        }

        return {
          yieldPortions: recipe.yieldPortions,
          portions: er.portions,
          ingredients: recipe.ingredients.map((ing) => {
            const cat = byId.get(ing.ingredientId);
            return {
              ingredientId: ing.ingredientId,
              name: cat?.name ?? ing.name,
              unit: cat?.unit ?? ing.unit,
              quantity: ing.quantity,
              supplierId: cat?.supplier_id ?? null,
              supplierName: cat?.supplier_id
                ? (supplierName.get(cat.supplier_id) ?? null)
                : null,
              unitPrice: cat?.unit_price ?? null,
            };
          }),
        };
      }),
    );

    const lines = buildShoppingLines(recipesForShopping)
      .map((l) => {
        const stock = stockById.get(l.ingredientId);
        return {
          ...l,
          quantity: quantityAfterStock(
            l.quantity,
            l.unit,
            stock?.qty ?? 0,
            stock?.unit ?? l.unit,
          ),
        };
      })
      .filter((l) => l.quantity > 0);

    if (existing) {
      await db.from("shopping_lists").delete().eq("id", (existing as ShoppingListRow).id);
    }

    const { data: listRow, error } = await db
      .from("shopping_lists")
      .insert({ event_id: eventId, status: "pendiente" })
      .select("*")
      .single();
    const list = assertOk(listRow as ShoppingListRow | null, error, "No se pudo generar la lista");

    if (lines.length) {
      const { error: itemErr } = await db.from("shopping_list_items").insert(
        lines.map((l) => ({
          shopping_list_id: list.id,
          ingredient_id: l.ingredientId,
          quantity: l.quantity,
          unit: l.unit,
          purchased: false,
        })),
      );
      if (itemErr) throw new Error(itemErr.message);
    }

    return loadShoppingList(list);
  },

  async updateShoppingList(
    eventId: number,
    body: { items?: Array<{ id: number; purchased: boolean }>; status?: ShoppingListStatus },
  ): Promise<ShoppingList> {
    const db = getSupabase();
    const { data: list, error } = await db
      .from("shopping_lists")
      .select("*")
      .eq("event_id", eventId)
      .maybeSingle();
    const row = assertOk(
      list as ShoppingListRow | null,
      error,
      "No hay lista de compras. Genérala primero.",
    );

    if (body.status) {
      const { error: stErr } = await db
        .from("shopping_lists")
        .update({ status: body.status })
        .eq("id", row.id);
      if (stErr) throw new Error(stErr.message);
    }
    if (body.items) {
      const currentList = await loadShoppingList(row);
      for (const patch of body.items) {
        const current = currentList.items.find((i) => i.id === patch.id);
        if (current && current.purchased !== patch.purchased) {
          const cat = await db
            .from("ingredients")
            .select("id, unit, stock_qty")
            .eq("id", current.ingredientId)
            .maybeSingle();
          const ing = cat.data as Pick<IngredientRow, "id" | "unit" | "stock_qty"> | null;
          if (ing) {
            const nextStock = applyPurchaseToStock(
              ing.stock_qty ?? 0,
              ing.unit,
              current.quantity,
              current.unit,
              current.purchased,
              patch.purchased,
            );
            const delta = roundQty(nextStock - (ing.stock_qty ?? 0));
            if (delta !== 0) {
              await applyCloudDelta(ing.id, delta, delta > 0 ? "recepcion" : "ajuste", {
                note: delta > 0 ? "Marcado en la lista de compras" : "Desmarcado en la lista de compras",
                eventId,
              });
            }
          }
        }
        const { error: pErr } = await db
          .from("shopping_list_items")
          .update({ purchased: patch.purchased })
          .eq("id", patch.id)
          .eq("shopping_list_id", row.id);
        if (pErr) throw new Error(pErr.message);
      }
    }

    const { data: refreshed } = await db
      .from("shopping_lists")
      .select("*")
      .eq("id", row.id)
      .single();
    return loadShoppingList(assertOk(refreshed as ShoppingListRow | null, null, "Lista no encontrada"));
  },

  async listQuotes(): Promise<QuoteSummary[]> {
    const db = getSupabase();
    const { data, error } = await db.from("quotes").select("*").order("quote_date", {
      ascending: false,
    });
    const rows = assertOk(data as QuoteRow[] | null, error, "No se pudieron cargar cotizaciones");
    if (!rows.length) return [];

    const eventIds = [...new Set(rows.map((q) => q.event_id))];
    const { data: events } = await db
      .from("events")
      .select("id, title, client_id")
      .in("id", eventIds);
    const eventMap = new Map(
      ((events as Array<{ id: number; title: string; client_id: number }> | null) ?? []).map((e) => [
        e.id,
        e,
      ]),
    );
    const clientIds = [...new Set([...eventMap.values()].map((e) => e.client_id))];
    const { data: clients } = clientIds.length
      ? await db.from("clients").select("id, name, phone").in("id", clientIds)
      : { data: [] as Array<{ id: number; name: string; phone: string | null }> };
    const clientName = new Map((clients ?? []).map((c) => [c.id, c.name]));
    const clientPhone = new Map((clients ?? []).map((c) => [c.id, c.phone ?? null]));
    const pays = await loadPayments(rows.map((q) => q.id));

    return rows.map((q) => {
      const ev = eventMap.get(q.event_id);
      const payments = pays.get(q.id) ?? [];
      return {
        id: q.id,
        eventId: q.event_id,
        quoteNumber: q.quote_number,
        quoteDate: iso(q.quote_date),
        items: q.items ?? [],
        total: q.total,
        notes: q.notes,
        status: q.status,
        depositAmount: payments.length ? sumPayments(payments) : (q.deposit_amount ?? 0),
        foodCost: q.food_cost ?? 0,
        payments,
        eventTitle: ev?.title ?? "—",
        clientName: ev ? (clientName.get(ev.client_id) ?? "—") : "—",
        clientPhone: ev ? (clientPhone.get(ev.client_id) ?? null) : null,
        createdAt: iso(q.created_at),
        ...quoteMeta(q),
      };
    });
  },

  async getQuote(id: number): Promise<QuoteDetail> {
    const db = getSupabase();
    const { data, error } = await db.from("quotes").select("*").eq("id", id).maybeSingle();
    const q = assertOk(data as QuoteRow | null, error, "Cotización no encontrada");
    const { data: ev } = await db.from("events").select("*").eq("id", q.event_id).maybeSingle();
    const event = ev as EventRow | null;
    const { data: client } = event
      ? await db.from("clients").select("*").eq("id", event.client_id).maybeSingle()
      : { data: null };
    const c = client as ClientRow | null;
    const payments = (await loadPayments([q.id])).get(q.id) ?? [];

    return {
      id: q.id,
      eventId: q.event_id,
      quoteNumber: q.quote_number,
      quoteDate: iso(q.quote_date),
      items: q.items ?? [],
      total: q.total,
      notes: q.notes,
      status: q.status,
      depositAmount: payments.length ? sumPayments(payments) : (q.deposit_amount ?? 0),
      foodCost: q.food_cost ?? 0,
      payments,
      eventTitle: event?.title ?? "—",
      clientName: c?.name ?? "—",
      createdAt: iso(q.created_at),
      eventDate: event ? iso(event.event_date) : "",
      attendees: event?.attendees ?? 0,
      location: event?.location ?? null,
      clientEmail: c?.email ?? null,
      clientPhone: c?.phone ?? null,
      clientCompany: c?.company ?? null,
      updatedAt: iso(q.updated_at),
      ...quoteMeta(q),
    };
  },

  async createQuote(body: QuoteInput): Promise<QuoteDetail> {
    const db = getSupabase();
    const { data: ev } = await db.from("events").select("id, event_date").eq("id", body.eventId).maybeSingle();
    if (!ev) fail("Debes vincular la cotización a un evento");

    const { data, error } = await db
      .from("quotes")
      .insert({
        event_id: body.eventId,
        quote_number: body.quoteNumber ?? null,
        quote_date: body.quoteDate ?? new Date().toISOString(),
        items: body.items,
        total: quoteTotal(body.items),
        notes: body.notes ?? null,
        status: body.status,
        deposit_amount: 0,
        food_cost: Math.max(0, Math.round(Number(body.foodCost) || 0)),
        version: 1,
        public_token: randomToken().slice(0, 32),
        due_date: body.dueDate ?? (ev as { event_date?: string }).event_date ?? null,
        valid_until: resolveValidUntil(body.validUntil, new Date(body.quoteDate ?? Date.now())).toISOString(),
      })
      .select("*")
      .single();
    const row = assertOk(data as QuoteRow | null, error, "No se pudo crear la cotización");
    await replaceCloudPayments(row.id, body);
    await syncEventFromQuote(body.eventId, body.status);
    return cloud.getQuote(row.id);
  },

  async updateQuote(id: number, body: QuoteInput): Promise<QuoteDetail> {
    const patch: Record<string, unknown> = {
      event_id: body.eventId,
      quote_number: body.quoteNumber ?? null,
      quote_date: body.quoteDate ?? new Date().toISOString(),
      items: body.items,
      total: quoteTotal(body.items),
      notes: body.notes ?? null,
      status: body.status,
      food_cost: Math.max(0, Math.round(Number(body.foodCost) || 0)),
      updated_at: new Date().toISOString(),
    };
    if (body.dueDate !== undefined) patch.due_date = body.dueDate;
    if (body.validUntil !== undefined) {
      patch.valid_until = body.validUntil
        ? resolveValidUntil(body.validUntil, new Date(body.quoteDate ?? Date.now())).toISOString()
        : null;
    }
    if (body.lastContactedAt !== undefined) patch.last_contacted_at = body.lastContactedAt;
    const { data, error } = await getSupabase()
      .from("quotes")
      .update(patch)
      .eq("id", id)
      .select("*")
      .single();
    assertOk(data as QuoteRow | null, error, "Cotización no encontrada");
    await replaceCloudPayments(id, body);
    await syncEventFromQuote(body.eventId, body.status);
    return cloud.getQuote(id);
  },

  async deleteQuote(id: number): Promise<{ ok: boolean }> {
    const { error } = await getSupabase().from("quotes").delete().eq("id", id);
    if (error) throw new Error(error.message);
    return { ok: true };
  },

  async duplicateQuote(id: number): Promise<QuoteDetail> {
    const source = await cloud.getQuote(id);
    const db = getSupabase();
    const { data: siblings } = await db
      .from("quotes")
      .select("version")
      .eq("event_id", source.eventId)
      .order("version", { ascending: false })
      .limit(1);
    const nextVersion = ((siblings as Array<{ version: number | null }> | null)?.[0]?.version ?? source.version ?? 1) + 1;
    const { data, error } = await db
      .from("quotes")
      .insert({
        event_id: source.eventId,
        quote_number: source.quoteNumber ? `${source.quoteNumber}-v${nextVersion}` : null,
        quote_date: new Date().toISOString(),
        items: source.items,
        total: source.total,
        notes: source.notes,
        status: "borrador",
        deposit_amount: 0,
        food_cost: source.foodCost,
        version: nextVersion,
        parent_quote_id: source.id,
        public_token: randomToken().slice(0, 32),
        due_date: source.dueDate,
        valid_until: resolveValidUntil(null, new Date()).toISOString(),
      })
      .select("*")
      .single();
    const row = assertOk(data as QuoteRow | null, error, "No se pudo duplicar la cotización");
    return cloud.getQuote(row.id);
  },

  async getPublicQuote(token: string) {
    return rpcJson<PublicQuoteView>("crm_quote_public", { p_token: token });
  },

  async respondPublicQuote(token: string, action: "accept" | "reject") {
    return rpcJson<PublicQuoteView>("crm_quote_public_respond", { p_token: token, p_action: action });
  },

  async updateUserRole(id: number, role: string) {
    const res = await rpcJson<{ user: AuthRpcUser }>("crm_auth_set_role", {
      p_user_id: id,
      p_role: role,
    });
    return toPublicUser(res.user);
  },

  async authStatus() {
    const status = await rpcJson<{
      configured: boolean;
      user: AuthRpcUser | null;
      hasRecovery: boolean;
      demoAvailable?: boolean;
    }>("crm_auth_status");
    return {
      configured: Boolean(status.configured),
      user: status.user ? toPublicUser(status.user) : null,
      hasRecovery: Boolean(status.hasRecovery),
      demoAvailable:
        status.demoAvailable !== false && parseDemoLoginFlag(import.meta.env.VITE_DEMO_LOGIN),
    };
  },

  async authSetup(body: { name: string; email: string; password: string }) {
    const name = body.name.trim();
    const email = body.email.trim().toLowerCase();
    if (!name) fail("El nombre es obligatorio");
    if (!email.includes("@")) fail("Indica un email válido");
    if (body.password.length < 8) fail("La contraseña debe tener al menos 8 caracteres");
    const hashed = await hashPassword(body.password);
    const recoveryCode = randomRecoveryCode();
    const recovery = await hashPassword(normalizeRecoveryCode(recoveryCode));
    const res = await rpcJson<AuthRpcSession>("crm_auth_setup", {
      p_name: name,
      p_email: email,
      p_password_salt: hashed.salt,
      p_password_hash: hashed.hash,
      p_recovery_salt: recovery.salt,
      p_recovery_hash: recovery.hash,
    });
    return { user: toPublicUser(res.user), token: res.token, recoveryCode };
  },

  async authLogin(body: { email: string; password: string }) {
    const email = body.email.trim().toLowerCase();
    const { salt } = await rpcJson<{ salt: string }>("crm_auth_login_salt", { p_email: email });
    const hashed = await hashPassword(body.password, salt);
    const res = await rpcJson<AuthRpcSession>("crm_auth_login", {
      p_email: email,
      p_password_hash: hashed.hash,
    });
    return { user: toPublicUser(res.user), token: res.token };
  },

  async authDemoLogin() {
    if (!parseDemoLoginFlag(import.meta.env.VITE_DEMO_LOGIN)) {
      fail("El acceso de prueba está desactivado");
    }
    try {
      const res = await rpcJson<AuthRpcSession>("crm_auth_demo");
      return { user: toPublicUser(res.user), token: res.token };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (/crm_auth_demo|does not exist|PGRST202|schema cache/i.test(msg)) {
        fail("Falta aplicar supabase/migrations/007_demo_login.sql en el SQL Editor de Supabase.");
      }
      throw e;
    }
  },

  async authLogout() {
    await rpcJson<{ ok: boolean }>("crm_auth_logout");
    return { ok: true };
  },

  async authListUsers(): Promise<AuthUser[]> {
    const rows = await rpcJson<AuthRpcUser[]>("crm_auth_users");
    return (rows ?? []).map(toPublicUser);
  },

  async authAddUser(body: { name: string; email: string; password: string }) {
    const name = body.name.trim();
    const email = body.email.trim().toLowerCase();
    if (!name) fail("El nombre es obligatorio");
    if (!email.includes("@")) fail("Indica un email válido");
    if (body.password.length < 8) fail("La contraseña debe tener al menos 8 caracteres");
    const hashed = await hashPassword(body.password);
    const res = await rpcJson<{ user: AuthRpcUser }>("crm_auth_add_user", {
      p_name: name,
      p_email: email,
      p_password_salt: hashed.salt,
      p_password_hash: hashed.hash,
    });
    return { user: toPublicUser(res.user) };
  },

  async authChangePassword(body: { currentPassword: string; password: string }) {
    if (body.password.length < 8) fail("La contraseña debe tener al menos 8 caracteres");
    const { salt } = await rpcJson<{ salt: string }>("crm_auth_password_salt");
    const current = await hashPassword(body.currentPassword, salt);
    const next = await hashPassword(body.password);
    const changed = await rpcJson<{ ok?: boolean; token: string }>("crm_auth_change_password", {
      p_current_hash: current.hash,
      p_new_salt: next.salt,
      p_new_hash: next.hash,
    });
    return { ok: true, token: changed.token };
  },

  async authDeleteUser(id: number) {
    await rpcJson<{ ok: boolean }>("crm_auth_delete_user", { p_user_id: id });
    return { ok: true };
  },

  async authResetUserPassword(body: { userId: number; password: string }) {
    if (body.password.length < 8) fail("La contraseña debe tener al menos 8 caracteres");
    const hashed = await hashPassword(body.password);
    await rpcJson<{ ok: boolean }>("crm_auth_reset_password", {
      p_user_id: body.userId,
      p_new_salt: hashed.salt,
      p_new_hash: hashed.hash,
    });
    return { ok: true };
  },

  async authIssueRecoveryCode() {
    const recoveryCode = randomRecoveryCode();
    const hashed = await hashPassword(normalizeRecoveryCode(recoveryCode));
    await rpcJson<{ ok: boolean }>("crm_auth_set_recovery", {
      p_code_salt: hashed.salt,
      p_code_hash: hashed.hash,
    });
    return { recoveryCode };
  },

  async authRecover(body: { email: string; code: string; password: string }) {
    const email = body.email.trim().toLowerCase();
    if (body.password.length < 8) fail("La contraseña debe tener al menos 8 caracteres");
    const { salt } = await rpcJson<{ salt: string }>("crm_auth_recovery_salt", { p_email: email });
    const codeHash = await hashPassword(normalizeRecoveryCode(body.code), salt);
    const hashed = await hashPassword(body.password);
    const res = await rpcJson<AuthRpcSession>("crm_auth_recover", {
      p_email: email,
      p_code_hash: codeHash.hash,
      p_new_salt: hashed.salt,
      p_new_hash: hashed.hash,
    });
    return { user: toPublicUser(res.user), token: res.token };
  },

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
    const shopping = assertOk(list as { id: number } | null, listErr, "No hay lista de compras. Genérala primero.");
    const { data: itemData, error: itemErr } = await db
      .from("shopping_list_items")
      .select("*")
      .eq("shopping_list_id", shopping.id);
    const items = assertOk(itemData as Array<{
      ingredient_id: number;
      quantity: number;
      unit: IngredientUnit;
      purchased: boolean;
    }> | null, itemErr, "No se pudo leer la lista");
    const ingredientIds = [...new Set(items.map((item) => item.ingredient_id))];
    const { data: ingData } = ingredientIds.length
      ? await db.from("ingredients").select("id, name, unit, unit_price, supplier_id").in("id", ingredientIds)
      : { data: [] as Array<{ id: number; name: string; unit: IngredientUnit; unit_price: number | null; supplier_id: number | null }> };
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
      ? (
          await db.from("shopping_lists").select("id").eq("event_id", order.eventId).maybeSingle()
        ).data as { id: number } | null
      : null;
    let receivedSomething = false;
    for (const item of order.items) {
      const target = requested.has(item.id) ? (requested.get(item.id) as number) : item.quantity;
      if (target + 1e-9 < item.receivedQty) fail(`No se puede recibir menos de lo ya ingresado en ${item.name}`);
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
          fail(`No se puede sumar ${catalog.name}: la unidad de la orden no coincide con el catálogo`);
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
    const updated = (await loadCloudOrders(order.eventId ?? undefined)).find((row) => row.id === id);
    if (!updated) fail("Orden no encontrada");
    return updated;
  },

  async exportSnapshot(): Promise<Record<string, unknown>> {
    const [
      clients,
      suppliers,
      ingredients,
      recipes,
      summaries,
      quotes,
      purchaseOrders,
      teamUsers,
      shoppingLists,
      stockMovements,
      companySettings,
    ] = await Promise.all([
      cloud.listClients(),
      cloud.listSuppliers(),
      cloud.listIngredients(),
      cloud.listRecipes(),
      cloud.listEvents(),
      cloud.listQuotes(),
      cloud.listPurchaseOrders(),
      cloud.authListUsers(),
      listCloudShoppingLists(),
      listAllCloudMovements(),
      cloud.getCompanySettings().catch(() => null),
    ]);
    const events = [];
    for (const summary of summaries) events.push(await cloud.getEvent(summary.id));
    return {
      clients,
      suppliers,
      ingredients,
      recipes,
      events,
      quotes,
      shoppingLists,
      purchaseOrders,
      stockMovements,
      teamUsers,
      teamSessions: [],
      teamRecovery: null,
      ingredientPrices: [],
      payments: [],
      seq: {},
      companySettings,
    };
  },

  async getCompanySettings(): Promise<CompanySettings> {
    const { data, error } = await getSupabase()
      .from("company_settings")
      .select("*")
      .eq("id", 1)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return { ...DEFAULT_COMPANY_SETTINGS };
    const row = data as {
      company_name?: string;
      phone?: string;
      email?: string;
      address?: string;
      quote_notes?: string;
      quote_validity_days?: number;
      add_iva?: boolean;
      iva_rate?: number;
    };
    return normalizeCompanySettings({
      companyName: row.company_name,
      phone: row.phone,
      email: row.email,
      address: row.address,
      quoteNotes: row.quote_notes,
      quoteValidityDays: row.quote_validity_days,
      addIva: row.add_iva,
      ivaRate: row.iva_rate,
    });
  },

  async saveCompanySettings(settings: CompanySettings): Promise<CompanySettings> {
    const next = normalizeCompanySettings(settings);
    const { error } = await getSupabase().from("company_settings").upsert(
      {
        id: 1,
        company_name: next.companyName,
        phone: next.phone,
        email: next.email,
        address: next.address,
        quote_notes: next.quoteNotes,
        quote_validity_days: next.quoteValidityDays,
        add_iva: next.addIva,
        iva_rate: next.ivaRate,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" },
    );
    if (error) throw new Error(error.message);
    return next;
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

