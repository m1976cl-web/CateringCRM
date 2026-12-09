import type { EventReadiness } from "../shared/eventReadiness";
import { buildCloudMigrationPlan, type CloudMigrationInput } from "../shared/cloudMigration";
import type { DietaryTag, EventExpense, EventStaff, PackingItem } from "../shared/ops";
import type { PurchaseOrderStatus, StockMovementKind } from "../shared/procurement";
import type { TeamRole } from "../shared/roles";
import { unpackRecipeCategory } from "../shared/recipeMeta";
import type {
  ClientInput,
  EventInput,
  EventStatus,
  IngredientInput,
  IngredientUnit,
  QuoteInput,
  QuoteItem,
  QuotePaymentInput,
  QuoteStatus,
  RecipeInput,
  ServiceType,
  ShoppingListStatus,
  SupplierInput,
} from "../shared/types";
import {
  collectionsHaveBusinessData,
  normalizeBackupCollections,
  readBackupCollections,
  readStoredCompanySettings,
  restoreBackupJson,
  serializeBackup,
} from "./backup";
import { local } from "./localStore";
import { notifyOfflineFallback } from "./offlineBanner";
import type { PublicQuoteView } from "./publicQuote";
import { ApiHttpError, routePublicQuote } from "./publicQuoteRouter";
import { getSessionToken } from "./session";
import {
  loadCompanySettings,
  normalizeCompanySettings,
  saveCompanySettings,
  type CompanySettings,
} from "./settings";
import { isSupabaseConfigured } from "./supabase";
import { cloud } from "./supabaseStore";

export type Client = ClientInput & {
  id: number;
  createdAt: string;
  updatedAt: string;
};

export type Supplier = SupplierInput & {
  id: number;
  createdAt: string;
  updatedAt: string;
};

export type Ingredient = {
  id: number;
  name: string;
  unit: IngredientUnit;
  supplierId: number | null;
  unitPrice: number | null;
  stockQty: number;
  minStock: number;
  supplierName?: string | null;
  createdAt: string;
  updatedAt: string;
  priceHistory?: Array<{ id: number; unitPrice: number; recordedAt: string }>;
};

export type Recipe = {
  id: number;
  name: string;
  yieldPortions: number;
  category: string | null;
  suitableServices: ServiceType[];
  instructions: string | null;
  estimatedCost: number | null;
  imageUrl: string | null;
  allergenTags: DietaryTag[];
  ingredients: Array<{
    id: number;
    ingredientId: number;
    quantity: number;
    name: string;
    unit: IngredientUnit;
  }>;
  createdAt: string;
  updatedAt: string;
};

function normalizeRecipe(raw: Omit<Recipe, "suitableServices"> & { suitableServices?: ServiceType[]; imageUrl?: string | null; allergenTags?: string[] }): Recipe {
  const unpacked = unpackRecipeCategory(raw.category);
  const fromCol = raw.suitableServices?.length ? raw.suitableServices : [];
  return {
    ...raw,
    imageUrl: raw.imageUrl ?? null,
    allergenTags: Array.isArray(raw.allergenTags) ? (raw.allergenTags as DietaryTag[]) : [],
    category: unpacked.category ?? (raw.category?.startsWith("svc:") ? null : raw.category),
    suitableServices: fromCol.length ? fromCol : unpacked.suitableServices,
  };
}

function packRecipeBody(body: RecipeInput): RecipeInput {
  // Persist suitableServices as real field; keep category as free text only.
  return {
    ...body,
    category: body.category?.startsWith("svc:")
      ? unpackRecipeCategory(body.category).category
      : body.category ?? null,
    suitableServices: body.suitableServices ?? [],
  };
}

export type EventSummary = {
  id: number;
  clientId: number;
  title: string;
  eventDate: string;
  location: string | null;
  attendees: number;
  status: EventStatus;
  estimatedCost: number | null;
  clientName: string;
  services: ServiceType[];
  setupTime?: string | null;
  serviceTime?: string | null;
  readiness: EventReadiness;
};

export type EventDetail = EventSummary & {
  stockConsumed: boolean;
  dietaryRestrictions: string | null;
  dietaryTags: DietaryTag[];
  setupTime: string | null;
  serviceTime: string | null;
  endTime: string | null;
  venueContact: string | null;
  venuePhone: string | null;
  packingItems: PackingItem[];
  expenses: EventExpense[];
  staff: EventStaff[];
  notes: string | null;
  recipes: Array<{
    id: number;
    recipeId: number;
    serviceType: ServiceType;
    portions: number;
    recipeName: string;
  }>;
  createdAt: string;
  updatedAt: string;
};

export type QuotePayment = QuotePaymentInput & { id: number };

export type QuoteSummary = {
  id: number;
  eventId: number;
  quoteNumber: string | null;
  quoteDate: string;
  items: QuoteItem[];
  total: number;
  notes: string | null;
  status: QuoteStatus;
  depositAmount: number;
  foodCost: number;
  payments: QuotePayment[];
  eventTitle: string;
  clientName: string;
  clientPhone: string | null;
  createdAt: string;
  version: number;
  parentQuoteId: number | null;
  publicToken: string | null;
  dueDate: string | null;
  validUntil: string | null;
  lastContactedAt: string | null;
};

export type QuoteDetail = QuoteSummary & {
  eventDate: string;
  attendees: number;
  location: string | null;
  clientEmail: string | null;
  clientCompany: string | null;
  updatedAt: string;
};

export type StockMovement = {
  id: number;
  ingredientId: number;
  ingredientName: string;
  unit: IngredientUnit;
  qty: number;
  kind: StockMovementKind;
  note: string | null;
  eventId: number | null;
  eventTitle: string | null;
  purchaseOrderId: number | null;
  createdAt: string;
};

export type PurchaseOrderItem = {
  id: number;
  ingredientId: number;
  name: string;
  quantity: number;
  unit: IngredientUnit;
  unitPrice: number;
  receivedQty: number;
};

export type PurchaseOrder = {
  id: number;
  supplierId: number | null;
  supplierName: string | null;
  eventId: number | null;
  eventTitle: string | null;
  status: PurchaseOrderStatus;
  invoiceNumber: string | null;
  invoiceTotal: number | null;
  notes: string | null;
  orderedAt: string;
  receivedAt: string | null;
  items: PurchaseOrderItem[];
};

export type ShoppingList = {
  id: number;
  eventId: number;
  status: ShoppingListStatus;
  generatedAt: string;
  items: Array<{
    id: number;
    ingredientId: number;
    quantity: number;
    unit: IngredientUnit;
    purchased: boolean;
    name: string;
    supplierId: number | null;
    supplierName: string | null;
    unitPrice: number | null;
  }>;
};

export type Dashboard = {
  counts: {
    clients: number;
    recipes: number;
    events: number;
    quotes: number;
    pendingShoppingLists: number;
  };
  upcoming: Array<{
    id: number;
    title: string;
    eventDate: string;
    attendees: number;
    status: EventStatus;
    clientId: number;
    clientName: string;
  }>;
  alerts: {
    confirmedSoon: number;
    needsAttention: number;
  };
};

export type AuthUser = {
  id: number;
  email: string;
  name: string;
  role: TeamRole;
};

export type AuthStatus = {
  configured: boolean;
  user: AuthUser | null;
  hasRecovery: boolean;
  demoAvailable: boolean;
};

export type DataMode = "supabase" | "netlify" | "static";

const STATIC_ONLY = import.meta.env.VITE_STATIC_ONLY === "true";

function usingSupabase(): boolean {
  return isSupabaseConfigured();
}

/** Backend activo: Supabase (nube) > Netlify API > localStorage. */
export function getDataMode(): DataMode {
  if (usingSupabase()) return "supabase";
  if (STATIC_ONLY) return "static";
  return "netlify";
}

export function getDataModeLabel(mode: DataMode = getDataMode()): string {
  switch (mode) {
    case "supabase":
      return "Nube (se comparte)";
    case "netlify":
      return "Servidor";
    case "static":
      return "Solo este dispositivo";
  }
}

/** true si se puede borrar todo (local o Supabase). En API Netlify no hay wipe. */
export function canClearAllData(): boolean {
  return usingSupabase() || STATIC_ONLY;
}

/** Restaurar un archivo reemplaza el localStorage. En nube o servidor no se hace. */
export function canRestoreBackup(mode: DataMode = getDataMode()): boolean {
  return mode === "static";
}

/** Migrar un respaldo o datos locales hacia Supabase cuando la nube está vacía. */
export function canMigrateToCloud(mode: DataMode = getDataMode()): boolean {
  return mode === "supabase";
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getSessionToken();
  const res = await fetch(path, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new ApiHttpError(
      typeof data?.error === "string" ? data.error : `Error ${res.status}`,
      res.status,
    );
  }
  return data as T;
}

function authRoute<Args extends unknown[], T>(
  cloudFn: (...args: Args) => Promise<T>,
  remoteFn: (...args: Args) => Promise<T>,
  localFn: (...args: Args) => T | Promise<T>,
): (...args: Args) => Promise<T> {
  return async (...args: Args) => {
    if (usingSupabase()) return cloudFn(...args);
    if (STATIC_ONLY) return await localFn(...args);
    return await remoteFn(...args);
  };
}

function rejectDuplicate<T>(id: number): Promise<T> {
  if (!Number.isFinite(id)) return Promise.reject(new Error("No se pudo duplicar"));
  return Promise.reject(new Error("Duplicar está disponible en este dispositivo"));
}

function route<Args extends unknown[], T>(
  cloudFn: (...args: Args) => Promise<T>,
  remoteFn: (...args: Args) => Promise<T>,
  localFn: (...args: Args) => T | Promise<T>,
): (...args: Args) => Promise<T> {
  return async (...args: Args) => {
    if (usingSupabase()) return cloudFn(...args);
    if (STATIC_ONLY) return await localFn(...args);
    try {
      return await remoteFn(...args);
    } catch {
      notifyOfflineFallback();
      return await localFn(...args);
    }
  };
}

const remote = {
  health: () => request<{ ok: boolean; db: boolean }>("/api/health"),
  dashboard: () => request<Dashboard>("/api/dashboard"),

  listClients: () => request<Client[]>("/api/clients"),
  getClient: (id: number) => request<Client>(`/api/clients/${id}`),
  createClient: (body: ClientInput) =>
    request<Client>("/api/clients", { method: "POST", body: JSON.stringify(body) }),
  updateClient: (id: number, body: ClientInput) =>
    request<Client>(`/api/clients/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteClient: (id: number) =>
    request<{ ok: boolean }>(`/api/clients/${id}`, { method: "DELETE" }),

  listSuppliers: () => request<Supplier[]>("/api/suppliers"),
  createSupplier: (body: SupplierInput) =>
    request<Supplier>("/api/suppliers", { method: "POST", body: JSON.stringify(body) }),
  updateSupplier: (id: number, body: SupplierInput) =>
    request<Supplier>(`/api/suppliers/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteSupplier: (id: number) =>
    request<{ ok: boolean }>(`/api/suppliers/${id}`, { method: "DELETE" }),

  listIngredients: () => request<Ingredient[]>("/api/ingredients"),
  createIngredient: (body: IngredientInput) =>
    request<Ingredient>("/api/ingredients", { method: "POST", body: JSON.stringify(body) }),
  updateIngredient: (id: number, body: IngredientInput) =>
    request<Ingredient>(`/api/ingredients/${id}`, {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  deleteIngredient: (id: number) =>
    request<{ ok: boolean }>(`/api/ingredients/${id}`, { method: "DELETE" }),

  listRecipes: () => request<Recipe[]>("/api/recipes"),
  getRecipe: (id: number) => request<Recipe>(`/api/recipes/${id}`),
  createRecipe: (body: RecipeInput) =>
    request<Recipe>("/api/recipes", { method: "POST", body: JSON.stringify(body) }),
  updateRecipe: (id: number, body: RecipeInput) =>
    request<Recipe>(`/api/recipes/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteRecipe: (id: number) =>
    request<{ ok: boolean }>(`/api/recipes/${id}`, { method: "DELETE" }),

  listEvents: () => request<EventSummary[]>("/api/events"),
  getEvent: (id: number) => request<EventDetail>(`/api/events/${id}`),
  createEvent: (body: EventInput) =>
    request<EventDetail>("/api/events", { method: "POST", body: JSON.stringify(body) }),
  updateEvent: (id: number, body: EventInput) =>
    request<EventDetail>(`/api/events/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteEvent: (id: number) =>
    request<{ ok: boolean }>(`/api/events/${id}`, { method: "DELETE" }),

  getShoppingList: (eventId: number, regenerate?: boolean) =>
    request<ShoppingList>(
      `/api/events/${eventId}/shopping-list${regenerate ? "?regenerate=1" : ""}`,
    ),
  updateShoppingList: (
    eventId: number,
    body: { items?: Array<{ id: number; purchased: boolean }>; status?: ShoppingListStatus },
  ) =>
    request<ShoppingList>(`/api/events/${eventId}/shopping-list`, {
      method: "PATCH",
      body: JSON.stringify(body),
    }),

  listStockMovements: (ingredientId?: number) =>
    request<StockMovement[]>(
      `/api/stock-movements${ingredientId ? `?ingredientId=${ingredientId}` : ""}`,
    ),
  createStockMovement: (body: {
    ingredientId: number;
    kind: StockMovementKind;
    qty: number;
    note?: string | null;
    eventId?: number | null;
  }) =>
    request<StockMovement>("/api/stock-movements", { method: "POST", body: JSON.stringify(body) }),

  listPurchaseOrders: (eventId?: number) =>
    request<PurchaseOrder[]>(`/api/purchase-orders${eventId ? `?eventId=${eventId}` : ""}`),
  createPurchaseOrders: (eventId: number) =>
    request<PurchaseOrder[]>("/api/purchase-orders", {
      method: "POST",
      body: JSON.stringify({ eventId, fromShopping: true }),
    }),
  receivePurchaseOrder: (
    id: number,
    body: {
      invoiceNumber?: string | null;
      invoiceTotal?: number | null;
      items: Array<{ id: number; receivedQty: number }>;
    },
  ) =>
    request<PurchaseOrder>(`/api/purchase-orders/${id}?action=receive`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
  cancelPurchaseOrder: (id: number) =>
    request<PurchaseOrder>(`/api/purchase-orders/${id}?action=cancel`, {
      method: "POST",
      body: JSON.stringify({}),
    }),

  listQuotes: () => request<QuoteSummary[]>("/api/quotes"),
  getQuote: (id: number) => request<QuoteDetail>(`/api/quotes/${id}`),
  createQuote: (body: QuoteInput) =>
    request<QuoteDetail>("/api/quotes", { method: "POST", body: JSON.stringify(body) }),
  updateQuote: (id: number, body: QuoteInput) =>
    request<QuoteDetail>(`/api/quotes/${id}`, { method: "PUT", body: JSON.stringify(body) }),
  deleteQuote: (id: number) =>
    request<{ ok: boolean }>(`/api/quotes/${id}`, { method: "DELETE" }),
  duplicateQuote: (id: number) =>
    request<QuoteDetail>(`/api/quotes/${id}/version`, { method: "POST" }),
  getPublicQuote: (token: string) =>
    request<PublicQuoteView>(`/api/public/quotes/${encodeURIComponent(token)}`),
  respondPublicQuote: (token: string, action: "accept" | "reject") =>
    request<PublicQuoteView>(`/api/public/quotes/${encodeURIComponent(token)}`, {
      method: "POST",
      body: JSON.stringify({ action }),
    }),

  authStatus: () => request<AuthStatus>("/api/auth?action=status"),
  authSetup: (body: { name: string; email: string; password: string }) =>
    request<{ user: AuthUser; token: string; recoveryCode: string }>("/api/auth?action=setup", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  authLogin: (body: { email: string; password: string }) =>
    request<{ user: AuthUser; token: string }>("/api/auth?action=login", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  authDemoLogin: () =>
    request<{ user: AuthUser; token: string }>("/api/auth?action=demo", { method: "POST" }),
  authLogout: () => request<{ ok: boolean }>("/api/auth?action=logout", { method: "POST" }),
  authListUsers: () => request<AuthUser[]>("/api/auth?action=users"),
  authAddUser: (body: { name: string; email: string; password: string }) =>
    request<{ user: AuthUser }>("/api/auth?action=users", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  authChangePassword: (body: { currentPassword: string; password: string }) =>
    request<{ ok: boolean; token: string }>("/api/auth?action=password", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  authDeleteUser: (id: number) =>
    request<{ ok: boolean }>(`/api/auth?action=users&id=${id}`, { method: "DELETE" }),
  authResetUserPassword: (body: { userId: number; password: string }) =>
    request<{ ok: boolean }>("/api/auth?action=reset-password", {
      method: "PUT",
      body: JSON.stringify(body),
    }),
  authIssueRecoveryCode: () =>
    request<{ recoveryCode: string }>("/api/auth?action=recovery-code", { method: "POST" }),
  authRecover: (body: { email: string; code: string; password: string }) =>
    request<{ user: AuthUser; token: string }>("/api/auth?action=recover", {
      method: "POST",
      body: JSON.stringify(body),
    }),
  authUpdateRole: async (userId: number, role: TeamRole) => {
    const res = await request<{ user: AuthUser }>("/api/auth?action=role", {
      method: "PATCH",
      body: JSON.stringify({ userId, role }),
    });
    return res.user;
  },

  getCompanySettings: () => request<CompanySettings>("/api/settings"),
  saveCompanySettings: (body: CompanySettings) =>
    request<CompanySettings>("/api/settings", { method: "PUT", body: JSON.stringify(body) }),
};

export const api = {
  health: route(cloud.health, remote.health, local.health),
  dashboard: route(cloud.dashboard, remote.dashboard, () => local.dashboard()),

  listClients: route(cloud.listClients, remote.listClients, local.listClients),
  getClient: route(cloud.getClient, remote.getClient, (id) => local.getClient(id)),
  createClient: route(cloud.createClient, remote.createClient, (body) => local.createClient(body)),
  updateClient: route(cloud.updateClient, remote.updateClient, (id, body) =>
    local.updateClient(id, body),
  ),
  deleteClient: route(cloud.deleteClient, remote.deleteClient, (id) => local.deleteClient(id)),

  listSuppliers: route(cloud.listSuppliers, remote.listSuppliers, local.listSuppliers),
  createSupplier: route(cloud.createSupplier, remote.createSupplier, (body) =>
    local.createSupplier(body),
  ),
  updateSupplier: route(cloud.updateSupplier, remote.updateSupplier, (id, body) =>
    local.updateSupplier(id, body),
  ),
  deleteSupplier: route(cloud.deleteSupplier, remote.deleteSupplier, (id) =>
    local.deleteSupplier(id),
  ),

  listIngredients: route(cloud.listIngredients, remote.listIngredients, () =>
    local.listIngredients(),
  ),
  createIngredient: route(cloud.createIngredient, remote.createIngredient, (body) =>
    local.createIngredient(body),
  ),
  updateIngredient: route(cloud.updateIngredient, remote.updateIngredient, (id, body) =>
    local.updateIngredient(id, body),
  ),
  deleteIngredient: route(cloud.deleteIngredient, remote.deleteIngredient, (id) =>
    local.deleteIngredient(id),
  ),

  listRecipes: async () => {
    const rows = await route(cloud.listRecipes, remote.listRecipes, local.listRecipes)();
    return rows.map((r) => normalizeRecipe(r));
  },
  getRecipe: async (id: number) =>
    normalizeRecipe(await route(cloud.getRecipe, remote.getRecipe, (x) => local.getRecipe(x))(id)),
  createRecipe: async (body: RecipeInput) =>
    normalizeRecipe(
      await route(cloud.createRecipe, remote.createRecipe, (b) => local.createRecipe(b))(
        packRecipeBody(body),
      ),
    ),
  updateRecipe: async (id: number, body: RecipeInput) =>
    normalizeRecipe(
      await route(cloud.updateRecipe, remote.updateRecipe, (x, b) => local.updateRecipe(x, b))(
        id,
        packRecipeBody(body),
      ),
    ),
  deleteRecipe: route(cloud.deleteRecipe, remote.deleteRecipe, (id) => local.deleteRecipe(id)),

  listEvents: route(cloud.listEvents, remote.listEvents, () => local.listEvents()),
  getEvent: route(cloud.getEvent, remote.getEvent, (id) => local.getEvent(id)),
  createEvent: route(cloud.createEvent, remote.createEvent, (body) => local.createEvent(body)),
  updateEvent: route(cloud.updateEvent, remote.updateEvent, (id, body) =>
    local.updateEvent(id, body),
  ),
  deleteEvent: route(cloud.deleteEvent, remote.deleteEvent, (id) => local.deleteEvent(id)),

  getShoppingList: route(
    (eventId: number, regenerate?: boolean) =>
      cloud.getShoppingList(eventId, regenerate ?? false),
    remote.getShoppingList,
    (eventId: number, regenerate?: boolean) =>
      local.getShoppingList(eventId, regenerate ?? false),
  ),
  updateShoppingList: route(cloud.updateShoppingList, remote.updateShoppingList, (eventId, body) =>
    local.updateShoppingList(eventId, body),
  ),

  listStockMovements: route(
    cloud.listStockMovements,
    remote.listStockMovements,
    (ingredientId) => local.listStockMovements(ingredientId),
  ),
  createStockMovement: route(
    cloud.createStockMovement,
    remote.createStockMovement,
    (body) => local.createStockMovement(body),
  ),
  listPurchaseOrders: route(
    cloud.listPurchaseOrders,
    remote.listPurchaseOrders,
    (eventId?: number) => local.listPurchaseOrders(eventId),
  ),
  createPurchaseOrders: route(
    cloud.createPurchaseOrders,
    remote.createPurchaseOrders,
    (eventId) => local.createPurchaseOrders(eventId),
  ),
  receivePurchaseOrder: route(
    cloud.receivePurchaseOrder,
    remote.receivePurchaseOrder,
    (id, body) => local.receivePurchaseOrder(id, body),
  ),
  cancelPurchaseOrder: route(
    cloud.cancelPurchaseOrder,
    remote.cancelPurchaseOrder,
    (id) => local.cancelPurchaseOrder(id),
  ),

  listQuotes: route(cloud.listQuotes, remote.listQuotes, () => local.listQuotes()),
  getQuote: route(cloud.getQuote, remote.getQuote, (id) => local.getQuote(id)),
  createQuote: route(cloud.createQuote, remote.createQuote, (body) => local.createQuote(body)),
  updateQuote: route(cloud.updateQuote, remote.updateQuote, (id, body) =>
    local.updateQuote(id, body),
  ),
  deleteQuote: route(cloud.deleteQuote, remote.deleteQuote, (id) => local.deleteQuote(id)),
  duplicateQuote: route(cloud.duplicateQuote, remote.duplicateQuote, (id) => local.duplicateQuote(id)),
  duplicateEvent: (id: number) =>
    getDataMode() === "static" ? local.duplicateEvent(id) : rejectDuplicate<EventDetail>(id),
  copyQuote: (id: number) =>
    getDataMode() === "static" ? local.copyQuote(id) : rejectDuplicate<QuoteDetail>(id),
  getPublicQuote: async (token: string) => {
    const t = decodeURIComponent(String(token ?? "")).trim();
    return routePublicQuote(getDataMode(), {
      cloud: () => cloud.getPublicQuote(t),
      remote: () => remote.getPublicQuote(t),
      local: () => local.getPublicQuote(t),
    });
  },
  respondPublicQuote: async (token: string, action: "accept" | "reject") => {
    const t = decodeURIComponent(String(token ?? "")).trim();
    return routePublicQuote(getDataMode(), {
      cloud: () => cloud.respondPublicQuote(t, action),
      remote: () => remote.respondPublicQuote(t, action),
      local: () => local.respondPublicQuote(t, action),
    });
  },

  authStatus: authRoute(cloud.authStatus, remote.authStatus, () => local.authStatus()),
  authSetup: authRoute(cloud.authSetup, remote.authSetup, (body) => local.authSetup(body)),
  authLogin: authRoute(cloud.authLogin, remote.authLogin, (body) => local.authLogin(body)),
  authDemoLogin: authRoute(cloud.authDemoLogin, remote.authDemoLogin, () => local.authDemoLogin()),
  authLogout: authRoute(cloud.authLogout, remote.authLogout, () => local.authLogout()),
  authListUsers: authRoute(cloud.authListUsers, remote.authListUsers, () => local.authListUsers()),
  authAddUser: authRoute(cloud.authAddUser, remote.authAddUser, (body) => local.authAddUser(body)),
  authChangePassword: authRoute(
    cloud.authChangePassword,
    remote.authChangePassword,
    (body) => local.authChangePassword(body),
  ),
  authDeleteUser: authRoute(cloud.authDeleteUser, remote.authDeleteUser, (id) =>
    local.authDeleteUser(id),
  ),
  authResetUserPassword: authRoute(
    cloud.authResetUserPassword,
    remote.authResetUserPassword,
    (body) => local.authResetUserPassword(body),
  ),
  authIssueRecoveryCode: authRoute(
    cloud.authIssueRecoveryCode,
    remote.authIssueRecoveryCode,
    () => local.authIssueRecoveryCode(),
  ),
  authRecover: authRoute(cloud.authRecover, remote.authRecover, (body) => local.authRecover(body)),
  authUpdateRole: authRoute(
    (id, role) => cloud.updateUserRole(id, role),
    remote.authUpdateRole,
    (id, role) => local.updateUserRole(id, role),
  ),

  isEmpty: async (): Promise<boolean> => {
    if (usingSupabase()) return cloud.isEmpty();
    if (STATIC_ONLY) return local.isEmpty();
    try {
      const d = await remote.dashboard();
      return (
        d.counts.clients === 0 &&
        d.counts.events === 0 &&
        d.counts.recipes === 0
      );
    } catch {
      return local.isEmpty();
    }
  },

  clearAll: async (): Promise<{ ok: boolean }> => {
    if (usingSupabase()) return cloud.clearAll();
    if (STATIC_ONLY) return local.clearAll();
    throw new Error(
      "En modo servidor no se pueden borrar todos los datos desde aquí. Usa la base de datos o cambia a modo local/nube.",
    );
  },

  getCompanySettings: async (): Promise<CompanySettings> => {
    const mode = getDataMode();
    if (mode === "static") return loadCompanySettings();
    try {
      const next =
        mode === "supabase" ? await cloud.getCompanySettings() : await remote.getCompanySettings();
      const normalized = normalizeCompanySettings(next);
      saveCompanySettings(normalized);
      return normalized;
    } catch {
      return loadCompanySettings();
    }
  },
  saveCompanySettings: async (body: CompanySettings): Promise<CompanySettings> => {
    const normalized = normalizeCompanySettings(body);
    const mode = getDataMode();
    if (mode === "supabase") {
      const saved = await cloud.saveCompanySettings(normalized);
      saveCompanySettings(saved);
      return saved;
    }
    if (mode === "netlify") {
      const saved = await remote.saveCompanySettings(normalized);
      saveCompanySettings(saved);
      return saved;
    }
    saveCompanySettings(normalized);
    return normalized;
  },

  exportBackup: async (): Promise<string> => {
    const collections = await loadActiveBackupCollections();
    return serializeBackup(collections, new Date().toISOString());
  },
  importLocalBackup: (json: string): { ok: boolean } => {
    const result = restoreBackupJson(json, localStorage);
    if (!result.ok) throw new Error(result.error);
    return { ok: true };
  },
  importCloudBackup: async (collections: CloudMigrationInput): Promise<{
    clients: number;
    events: number;
    recipes: number;
    quotes: number;
  }> => {
    if (!usingSupabase()) {
      throw new Error("La migración a la nube solo está disponible en modo Supabase.");
    }
    const planned = buildCloudMigrationPlan(collections);
    if (!planned.ok) throw new Error(planned.error);
    const result = await cloud.importBackup(planned.plan);
    if (planned.plan.companySettings) {
      saveCompanySettings(planned.plan.companySettings);
    }
    return result;
  },
};

async function loadActiveBackupCollections() {
  const companySettings = readStoredCompanySettings(localStorage);
  if (getDataMode() === "static") {
    const collections = readBackupCollections(localStorage);
    collections.companySettings = companySettings;
    return collections;
  }
  if (getDataMode() === "supabase") {
    const snapshot = await cloud.exportSnapshot();
    const fromCloud =
      snapshot.companySettings && typeof snapshot.companySettings === "object"
        ? (snapshot.companySettings as Record<string, unknown>)
        : companySettings;
    return normalizeBackupCollections(snapshot, fromCloud);
  }
  const remoteCollections = (await request<Record<string, unknown>>("/api/backup")) ?? {};
  const fromRemote =
    remoteCollections.companySettings && typeof remoteCollections.companySettings === "object"
      ? (remoteCollections.companySettings as Record<string, unknown>)
      : companySettings;
  return normalizeBackupCollections(remoteCollections, fromRemote);
}

export async function hasBackupData(): Promise<boolean> {
  if (getDataMode() === "static") {
    try {
      return collectionsHaveBusinessData(readBackupCollections(localStorage));
    } catch {
      return false;
    }
  }
  try {
    return !(await api.isEmpty());
  } catch {
    return false;
  }
}

export function formatDate(value: string | Date): string {
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString("es-CL", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDateOnly(value: string | Date): string {
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleDateString("es-CL", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  });
}

export function isSameCalendarDay(a: string | Date, b: Date = new Date()): boolean {
  const d = typeof a === "string" ? new Date(a) : a;
  if (Number.isNaN(d.getTime())) return false;
  return (
    d.getFullYear() === b.getFullYear() &&
    d.getMonth() === b.getMonth() &&
    d.getDate() === b.getDate()
  );
}

export function toDateInput(value: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())}`;
}

export function formatMoney(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return new Intl.NumberFormat("es-CL", {
    style: "currency",
    currency: "CLP",
    maximumFractionDigits: 0,
  }).format(value);
}

export function toDatetimeLocal(value: string | Date | null | undefined): string {
  if (!value) return "";
  const d = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
