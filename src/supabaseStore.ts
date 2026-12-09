import { applyPurchaseToStock, buildShoppingLines, quantityAfterStock, roundQty } from "../shared/shopping";
import type { CloudMigrationPlan } from "../shared/cloudMigration";
import {
  quoteTotal,
  type ClientInput,
  type EventInput,
  type EventStatus,
  type IngredientInput,
  type IngredientUnit,
  type QuoteInput,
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
import { randomToken } from "../shared/password";
import {
  defaultPackingItems,
  parseDietaryTags,
  parseExpenses,
  parsePackingItems,
  parseStaff,
  parseTimeHm,
} from "../shared/ops";
import { resolveValidUntil } from "../shared/quoteOffer";
import { buildReadiness, type EventReadiness } from "../shared/eventReadiness";
import {
  planMenuConsumption,
  shouldConsumeMenu,
  stockShortMessage,
} from "../shared/eventConsumption";
import type {
  Client,
  Dashboard,
  EventDetail,
  EventSummary,
  Ingredient,
  QuoteDetail,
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
import { cloudAuth } from "./supabase/auth";
import { importBackupToSupabase, isCloudBusinessEmpty } from "./supabase/migration";
import { cloudProcurement } from "./supabase/procurement";
import {
  applyCloudDelta,
  assertOk,
  fail,
  iso,
  listAllCloudMovements,
  listCloudShoppingLists,
  loadShoppingList,
  logCloudMovement,
  rpcJson,
  type IngredientRow,
  type QuotePaymentRow,
  type QuoteRow,
  type ShoppingListRow,
} from "./supabase/shared";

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

export const cloud = {
  ...cloudAuth,
  ...cloudProcurement,

  health: async () => {
    const db = getSupabase();
    const { error } = await db.from("clients").select("id").limit(1);
    return { ok: true, db: !error };
  },

  isEmpty: isCloudBusinessEmpty,

  importBackup(plan: CloudMigrationPlan) {
    return importBackupToSupabase(plan);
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
};

