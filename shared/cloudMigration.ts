import { normalizeCompanySettings, type CompanySettings } from "./companySettings";
import { parseDietaryTags, parseExpenses, parsePackingItems, parseStaff, type DietaryTag } from "./ops";
import { isPurchaseOrderStatus, isStockMovementKind, type PurchaseOrderStatus, type StockMovementKind } from "./procurement";
import { paymentsFromQuoteInput, sumPayments } from "./quoteLifecycle";
import {
  SHOPPING_LIST_STATUSES,
  isEventStatus,
  isIngredientUnit,
  isQuoteStatus,
  isServiceType,
  quoteTotal,
  type EventStatus,
  type IngredientUnit,
  type QuoteItem,
  type QuotePaymentInput,
  type QuoteStatus,
  type ServiceType,
  type ShoppingListStatus,
} from "./types";

export type CloudMigrationInput = {
  clients: unknown[];
  suppliers: unknown[];
  ingredients: unknown[];
  recipes: unknown[];
  events: unknown[];
  quotes: unknown[];
  payments?: unknown[];
  shoppingLists: unknown[];
  ingredientPrices: unknown[];
  stockMovements: unknown[];
  purchaseOrders: unknown[];
  companySettings: Record<string, unknown> | null;
};

export type MigrationSupplier = {
  oldId: number;
  name: string;
  contactName: string | null;
  phone: string | null;
  email: string | null;
  notes: string | null;
};

export type MigrationIngredient = {
  oldId: number;
  name: string;
  unit: IngredientUnit;
  oldSupplierId: number | null;
  unitPrice: number | null;
  stockQty: number;
  minStock: number;
};

export type MigrationIngredientPrice = {
  oldIngredientId: number;
  unitPrice: number;
  recordedAt: string;
};

export type MigrationRecipe = {
  oldId: number;
  name: string;
  yieldPortions: number;
  category: string | null;
  suitableServices: ServiceType[];
  instructions: string | null;
  estimatedCost: number | null;
  imageUrl: string | null;
  allergenTags: DietaryTag[];
  ingredients: Array<{ oldIngredientId: number; quantity: number }>;
};

export type MigrationClient = {
  oldId: number;
  name: string;
  phone: string | null;
  email: string | null;
  company: string | null;
  notes: string | null;
};

export type MigrationEvent = {
  oldId: number;
  oldClientId: number;
  title: string;
  eventDate: string;
  location: string | null;
  attendees: number;
  status: EventStatus;
  dietaryRestrictions: string | null;
  dietaryTags: DietaryTag[];
  setupTime: string | null;
  serviceTime: string | null;
  endTime: string | null;
  venueContact: string | null;
  venuePhone: string | null;
  packingItems: ReturnType<typeof parsePackingItems>;
  expenses: ReturnType<typeof parseExpenses>;
  staff: ReturnType<typeof parseStaff>;
  notes: string | null;
  estimatedCost: number | null;
  stockConsumed: boolean;
  services: ServiceType[];
  recipes: Array<{ oldRecipeId: number; serviceType: ServiceType; portions: number }>;
};

export type MigrationQuote = {
  oldId: number;
  oldEventId: number;
  quoteNumber: string | null;
  quoteDate: string;
  items: QuoteItem[];
  total: number;
  notes: string | null;
  status: QuoteStatus;
  depositAmount: number;
  foodCost: number;
  version: number;
  oldParentQuoteId: number | null;
  publicToken: string | null;
  dueDate: string | null;
  validUntil: string | null;
  lastContactedAt: string | null;
  payments: QuotePaymentInput[];
};

export type MigrationShoppingList = {
  oldId: number;
  oldEventId: number;
  status: ShoppingListStatus;
  generatedAt: string;
  items: Array<{
    oldIngredientId: number;
    quantity: number;
    unit: IngredientUnit;
    purchased: boolean;
  }>;
};

export type MigrationPurchaseOrder = {
  oldId: number;
  oldSupplierId: number | null;
  oldEventId: number | null;
  status: PurchaseOrderStatus;
  invoiceNumber: string | null;
  invoiceTotal: number | null;
  notes: string | null;
  orderedAt: string;
  receivedAt: string | null;
  items: Array<{
    oldIngredientId: number;
    quantity: number;
    unit: IngredientUnit;
    unitPrice: number;
    receivedQty: number;
  }>;
};

export type MigrationStockMovement = {
  oldIngredientId: number;
  qty: number;
  kind: StockMovementKind;
  note: string | null;
  oldEventId: number | null;
  oldPurchaseOrderId: number | null;
  createdAt: string;
};

export type CloudMigrationPlan = {
  suppliers: MigrationSupplier[];
  ingredients: MigrationIngredient[];
  ingredientPrices: MigrationIngredientPrice[];
  recipes: MigrationRecipe[];
  clients: MigrationClient[];
  events: MigrationEvent[];
  quotes: MigrationQuote[];
  shoppingLists: MigrationShoppingList[];
  purchaseOrders: MigrationPurchaseOrder[];
  stockMovements: MigrationStockMovement[];
  companySettings: CompanySettings | null;
};

function rec(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function posId(value: unknown): number | null {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : null;
}

function optText(value: unknown): string | null {
  if (value === undefined || value === null) return null;
  const s = String(value);
  return s === "" ? null : s;
}

function reqText(value: unknown, fallback: string): string {
  const s = String(value ?? "").trim();
  return s || fallback;
}

function num(value: unknown, fallback = 0): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function optNum(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function validIso(value: unknown, fallback?: string): string | null {
  if (value === undefined || value === null || value === "") return fallback ?? null;
  const d = new Date(String(value));
  if (Number.isNaN(d.getTime())) return fallback ?? null;
  return d.toISOString();
}

export function buildCloudMigrationPlan(
  input: CloudMigrationInput,
): { ok: true; plan: CloudMigrationPlan } | { ok: false; error: string } {
  const suppliers: MigrationSupplier[] = [];
  const supplierIds = new Set<number>();
  for (const raw of input.suppliers) {
    const r = rec(raw);
    const oldId = posId(r.id);
    if (!oldId) return { ok: false, error: "Hay un proveedor sin ID válido." };
    supplierIds.add(oldId);
    suppliers.push({
      oldId,
      name: reqText(r.name, `Proveedor #${oldId}`),
      contactName: optText(r.contactName),
      phone: optText(r.phone),
      email: optText(r.email),
      notes: optText(r.notes),
    });
  }

  const ingredients: MigrationIngredient[] = [];
  const ingredientIds = new Set<number>();
  for (const raw of input.ingredients) {
    const r = rec(raw);
    const oldId = posId(r.id);
    if (!oldId) return { ok: false, error: "Hay un ingrediente sin ID válido." };
    const unit = isIngredientUnit(r.unit) ? r.unit : "unidad";
    const supId = posId(r.supplierId);
    ingredientIds.add(oldId);
    ingredients.push({
      oldId,
      name: reqText(r.name, `Ingrediente #${oldId}`),
      unit,
      oldSupplierId: supId && supplierIds.has(supId) ? supId : null,
      unitPrice: optNum(r.unitPrice),
      stockQty: Math.max(0, num(r.stockQty, 0)),
      minStock: Math.max(0, num(r.minStock, 0)),
    });
  }

  const ingredientPrices: MigrationIngredientPrice[] = [];
  for (const raw of input.ingredientPrices) {
    const r = rec(raw);
    const oldIngredientId = posId(r.ingredientId);
    if (!oldIngredientId || !ingredientIds.has(oldIngredientId)) continue;
    const price = optNum(r.unitPrice);
    if (price == null) continue;
    ingredientPrices.push({
      oldIngredientId,
      unitPrice: price,
      recordedAt: validIso(r.recordedAt, new Date().toISOString()) as string,
    });
  }

  const recipes: MigrationRecipe[] = [];
  const recipeIds = new Set<number>();
  for (const raw of input.recipes) {
    const r = rec(raw);
    const oldId = posId(r.id);
    if (!oldId) return { ok: false, error: "Hay una receta sin ID válido." };
    const name = reqText(r.name, `Receta #${oldId}`);
    const suitableServices = Array.isArray(r.suitableServices)
      ? r.suitableServices.filter(isServiceType)
      : [];
    const ingsRaw = Array.isArray(r.ingredients) ? r.ingredients : [];
    const recipeIngs: Array<{ oldIngredientId: number; quantity: number }> = [];
    for (const item of ingsRaw) {
      const ir = rec(item);
      const oldIngId = posId(ir.ingredientId);
      if (!oldIngId || !ingredientIds.has(oldIngId)) {
        return { ok: false, error: `La receta «${name}» apunta a un ingrediente inexistente.` };
      }
      const quantity = num(ir.quantity, 0);
      if (quantity > 0) recipeIngs.push({ oldIngredientId: oldIngId, quantity });
    }
    recipeIds.add(oldId);
    recipes.push({
      oldId,
      name,
      yieldPortions: Math.max(1, Math.round(num(r.yieldPortions, 1))),
      category: optText(r.category),
      suitableServices,
      instructions: optText(r.instructions),
      estimatedCost: optNum(r.estimatedCost),
      imageUrl: optText(r.imageUrl),
      allergenTags: parseDietaryTags(r.allergenTags),
      ingredients: recipeIngs,
    });
  }

  const clients: MigrationClient[] = [];
  const clientIds = new Set<number>();
  for (const raw of input.clients) {
    const r = rec(raw);
    const oldId = posId(r.id);
    if (!oldId) return { ok: false, error: "Hay un cliente sin ID válido." };
    clientIds.add(oldId);
    clients.push({
      oldId,
      name: reqText(r.name, `Cliente #${oldId}`),
      phone: optText(r.phone),
      email: optText(r.email),
      company: optText(r.company),
      notes: optText(r.notes),
    });
  }

  const events: MigrationEvent[] = [];
  const eventIds = new Set<number>();
  for (const raw of input.events) {
    const r = rec(raw);
    const oldId = posId(r.id);
    if (!oldId) return { ok: false, error: "Hay un evento sin ID válido." };
    const title = reqText(r.title, `Evento #${oldId}`);
    const oldClientId = posId(r.clientId);
    if (!oldClientId || !clientIds.has(oldClientId)) {
      return { ok: false, error: `El evento «${title}» apunta a un cliente inexistente.` };
    }
    const eventDate = validIso(r.eventDate);
    if (!eventDate) {
      return {
        ok: false,
        error: `El evento «${title}» no tiene fecha válida. Asígnale una fecha antes de subirlo a la nube.`,
      };
    }
    const services = Array.isArray(r.services) ? r.services.filter(isServiceType) : [];
    const menuRaw = Array.isArray(r.recipes) ? r.recipes : [];
    const menu: MigrationEvent["recipes"] = [];
    for (const item of menuRaw) {
      const mr = rec(item);
      const oldRecipeId = posId(mr.recipeId);
      if (!oldRecipeId || !recipeIds.has(oldRecipeId)) {
        return { ok: false, error: `El menú de «${title}» usa una receta inexistente.` };
      }
      const serviceType = isServiceType(mr.serviceType) ? mr.serviceType : "otro";
      menu.push({
        oldRecipeId,
        serviceType,
        portions: Math.max(1, Math.round(num(mr.portions, 1))),
      });
    }
    eventIds.add(oldId);
    events.push({
      oldId,
      oldClientId,
      title,
      eventDate,
      location: optText(r.location),
      attendees: Math.max(1, Math.round(num(r.attendees, 1))),
      status: isEventStatus(r.status) ? r.status : "borrador",
      dietaryRestrictions: optText(r.dietaryRestrictions),
      dietaryTags: parseDietaryTags(r.dietaryTags),
      setupTime: optText(r.setupTime),
      serviceTime: optText(r.serviceTime),
      endTime: optText(r.endTime),
      venueContact: optText(r.venueContact),
      venuePhone: optText(r.venuePhone),
      packingItems: parsePackingItems(r.packingItems),
      expenses: parseExpenses(r.expenses),
      staff: parseStaff(r.staff),
      notes: optText(r.notes),
      estimatedCost: optNum(r.estimatedCost),
      stockConsumed: Boolean(r.stockConsumed),
      services,
      recipes: menu,
    });
  }

  const separatePaymentsByQuote = new Map<number, unknown[]>();
  for (const rawPay of input.payments ?? []) {
    const pr = rec(rawPay);
    const qId = posId(pr.quoteId);
    if (!qId) continue;
    const list = separatePaymentsByQuote.get(qId) ?? [];
    list.push(pr);
    separatePaymentsByQuote.set(qId, list);
  }

  const quotes: MigrationQuote[] = [];
  for (const raw of input.quotes) {
    const r = rec(raw);
    const oldId = posId(r.id);
    if (!oldId) return { ok: false, error: "Hay una cotización sin ID válido." };
    const oldEventId = posId(r.eventId);
    if (!oldEventId || !eventIds.has(oldEventId)) {
      return { ok: false, error: `La cotización #${oldId} apunta a un evento inexistente.` };
    }
    const rawItems = Array.isArray(r.items) ? r.items : [];
    const items: QuoteItem[] = rawItems.map((it) => {
      const ir = rec(it);
      return {
        description: String(ir.description ?? ""),
        quantity: Math.max(0, num(ir.quantity, 0)),
        unitPrice: Math.max(0, num(ir.unitPrice, 0)),
      };
    });
    const paySource = Array.isArray(r.payments) && r.payments.length > 0
      ? r.payments
      : separatePaymentsByQuote.get(oldId);
    const payments = paymentsFromQuoteInput({
      payments: paySource,
      depositAmount: r.depositAmount,
    });
    const total = quoteTotal(items);
    const depositAmount = sumPayments(payments);
    quotes.push({
      oldId,
      oldEventId,
      quoteNumber: optText(r.quoteNumber),
      quoteDate: validIso(r.quoteDate, new Date().toISOString()) as string,
      items,
      total,
      notes: optText(r.notes),
      status: isQuoteStatus(r.status) ? r.status : "borrador",
      depositAmount,
      foodCost: Math.max(0, num(r.foodCost, 0)),
      version: Math.max(1, Math.round(num(r.version, 1))),
      oldParentQuoteId: posId(r.parentQuoteId),
      publicToken: optText(r.publicToken),
      dueDate: validIso(r.dueDate),
      validUntil: validIso(r.validUntil),
      lastContactedAt: validIso(r.lastContactedAt),
      payments,
    });
  }
  quotes.sort((a, b) => a.version - b.version || a.oldId - b.oldId);

  const shoppingLists: MigrationShoppingList[] = [];
  for (const raw of input.shoppingLists) {
    const r = rec(raw);
    const oldId = posId(r.id) ?? shoppingLists.length + 1;
    const oldEventId = posId(r.eventId);
    if (!oldEventId || !eventIds.has(oldEventId)) continue;
    const itemsRaw = Array.isArray(r.items) ? r.items : [];
    const items = itemsRaw
      .map((it) => {
        const ir = rec(it);
        const oldIngredientId = posId(ir.ingredientId);
        if (!oldIngredientId || !ingredientIds.has(oldIngredientId)) return null;
        return {
          oldIngredientId,
          quantity: Math.max(0, num(ir.quantity, 0)),
          unit: isIngredientUnit(ir.unit) ? ir.unit : "unidad",
          purchased: Boolean(ir.purchased),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    shoppingLists.push({
      oldId,
      oldEventId,
      status:
        typeof r.status === "string" && (SHOPPING_LIST_STATUSES as readonly string[]).includes(r.status)
          ? (r.status as ShoppingListStatus)
          : "pendiente",
      generatedAt: validIso(r.generatedAt, new Date().toISOString()) as string,
      items,
    });
  }

  const purchaseOrders: MigrationPurchaseOrder[] = [];
  const orderIds = new Set<number>();
  for (const raw of input.purchaseOrders) {
    const r = rec(raw);
    const oldId = posId(r.id);
    if (!oldId) continue;
    const supId = posId(r.supplierId);
    const evId = posId(r.eventId);
    const itemsRaw = Array.isArray(r.items) ? r.items : [];
    const items = itemsRaw
      .map((it) => {
        const ir = rec(it);
        const oldIngredientId = posId(ir.ingredientId);
        if (!oldIngredientId || !ingredientIds.has(oldIngredientId)) return null;
        return {
          oldIngredientId,
          quantity: Math.max(0, num(ir.quantity, 0)),
          unit: isIngredientUnit(ir.unit) ? ir.unit : "unidad",
          unitPrice: Math.max(0, num(ir.unitPrice, 0)),
          receivedQty: Math.max(0, num(ir.receivedQty, 0)),
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    orderIds.add(oldId);
    purchaseOrders.push({
      oldId,
      oldSupplierId: supId && supplierIds.has(supId) ? supId : null,
      oldEventId: evId && eventIds.has(evId) ? evId : null,
      status: isPurchaseOrderStatus(r.status) ? r.status : "enviada",
      invoiceNumber: optText(r.invoiceNumber),
      invoiceTotal: optNum(r.invoiceTotal),
      notes: optText(r.notes),
      orderedAt: validIso(r.orderedAt, new Date().toISOString()) as string,
      receivedAt: validIso(r.receivedAt),
      items,
    });
  }

  const stockMovements: MigrationStockMovement[] = [];
  for (const raw of input.stockMovements) {
    const r = rec(raw);
    const oldIngredientId = posId(r.ingredientId);
    if (!oldIngredientId || !ingredientIds.has(oldIngredientId)) continue;
    const evId = posId(r.eventId);
    const poId = posId(r.purchaseOrderId);
    stockMovements.push({
      oldIngredientId,
      qty: num(r.qty, 0),
      kind: isStockMovementKind(r.kind) ? r.kind : "ajuste",
      note: optText(r.note),
      oldEventId: evId && eventIds.has(evId) ? evId : null,
      oldPurchaseOrderId: poId && orderIds.has(poId) ? poId : null,
      createdAt: validIso(r.createdAt, new Date().toISOString()) as string,
    });
  }

  const companySettings = input.companySettings
    ? normalizeCompanySettings(input.companySettings as Partial<CompanySettings>)
    : null;

  return {
    ok: true,
    plan: {
      suppliers,
      ingredients,
      ingredientPrices,
      recipes,
      clients,
      events,
      quotes,
      shoppingLists,
      purchaseOrders,
      stockMovements,
      companySettings,
    },
  };
}
