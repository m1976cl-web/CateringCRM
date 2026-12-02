import { LOCAL_STORE_KEY } from "./localStore";
import { SETTINGS_KEY } from "./settings";

export const BACKUP_FORMAT = "cateringcrm-backup";
export const BACKUP_VERSION = 1;
export const LAST_BACKUP_AT_KEY = "catering-crm:last-backup-at";
export const BACKUP_REMINDER_DISMISS_KEY = "catering-crm:backup-reminder-dismissed-at";
export const BACKUP_DATA_SINCE_KEY = "catering-crm:backup-data-since";
export const BACKUP_REMINDER_MS = 7 * 24 * 60 * 60 * 1000;

const EXPORTED_AT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/;

const SECRET_KEYS = new Set([
  "passwordHash",
  "passwordSalt",
  "password_hash",
  "password_salt",
  "recoveryHash",
  "recoverySalt",
  "recovery_hash",
  "recovery_salt",
  "recoveryCode",
  "recovery_code",
  "tokenHash",
  "token_hash",
  "sessionToken",
  "accessToken",
  "refreshToken",
  "access_token",
  "refresh_token",
  "anonKey",
  "anon_key",
  "serviceRole",
  "service_role",
  "serviceRoleKey",
  "codeHash",
  "codeSalt",
  "code_hash",
  "code_salt",
]);

const USER_SECRET_FIELDS = ["passwordSalt", "passwordHash", "recoverySalt", "recoveryHash"] as const;

const SPECS = [
  { key: "clients", label: "Clientes", kind: "array" },
  { key: "suppliers", label: "Proveedores", kind: "array" },
  { key: "ingredients", label: "Ingredientes", kind: "array" },
  { key: "recipes", label: "Recetas", kind: "array" },
  { key: "events", label: "Eventos", kind: "array" },
  { key: "quotes", label: "Cotizaciones", kind: "array" },
  { key: "payments", label: "Abonos", kind: "array" },
  { key: "shoppingLists", label: "Listas de compras", kind: "array" },
  { key: "teamUsers", label: "Equipo", kind: "array" },
  { key: "teamSessions", label: "Sesiones", kind: "array" },
  { key: "teamRecovery", label: "Recuperación", kind: "nullable" },
  { key: "ingredientPrices", label: "Precios", kind: "array" },
  { key: "stockMovements", label: "Stock", kind: "array" },
  { key: "purchaseOrders", label: "Compras", kind: "array" },
  { key: "seq", label: "Contadores", kind: "record" },
  { key: "companySettings", label: "Datos de empresa", kind: "nullable" },
] as const;

type SpecKey = (typeof SPECS)[number]["key"];

export const BACKUP_COLLECTION_KEYS = SPECS.map((spec) => spec.key);

const QUIET_KEYS = new Set<SpecKey>(["teamSessions", "teamRecovery", "seq"]);
const BUSINESS_IGNORE = new Set<SpecKey>(["teamUsers", "teamSessions", "teamRecovery", "seq", "companySettings"]);

export type BackupCollections = {
  clients: unknown[];
  suppliers: unknown[];
  ingredients: unknown[];
  recipes: unknown[];
  events: unknown[];
  quotes: unknown[];
  payments: unknown[];
  shoppingLists: unknown[];
  teamUsers: unknown[];
  teamSessions: unknown[];
  teamRecovery: Record<string, unknown> | null;
  ingredientPrices: unknown[];
  stockMovements: unknown[];
  purchaseOrders: unknown[];
  seq: Record<string, number>;
  companySettings: Record<string, unknown> | null;
};

export type LocalBackup = {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  collections: BackupCollections;
};

export type BackupValidation =
  | { ok: true; backup: LocalBackup }
  | { ok: false; error: string };

export type BackupStorage = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

export type CollectionCount = {
  key: SpecKey;
  label: string;
  count: number;
};

export type BackupReminderInput = {
  now: number;
  lastBackupAt: string | null;
  dismissedAt: string | null;
  dataSince: string | null;
  hasData: boolean;
};

const STORE_KEYS = new Set<string>(
  SPECS.filter((spec) => spec.key !== "companySettings").map((spec) => spec.key),
);

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return Object.prototype.toString.call(value) === "[object Object]";
}

function copyRecord(value: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value)) out[key] = value[key];
  return out;
}

export function stripSecrets<T>(value: T): T {
  if (Array.isArray(value)) return value.map((item) => stripSecrets(item)) as T;
  if (!isPlainObject(value)) return value;
  const out: Record<string, unknown> = {};
  for (const key of Object.keys(value)) {
    if (SECRET_KEYS.has(key)) continue;
    out[key] = stripSecrets(value[key]);
  }
  return out as T;
}

function asArray(value: unknown): unknown[] | null {
  return Array.isArray(value) ? value.slice() : null;
}

function asNullable(value: unknown): Record<string, unknown> | null | undefined {
  if (value === null) return null;
  if (!isPlainObject(value)) return undefined;
  return copyRecord(value);
}

function asSeq(value: unknown): Record<string, number> | null {
  if (!isPlainObject(value)) return null;
  const out: Record<string, number> = {};
  for (const key of Object.keys(value)) {
    const item = value[key];
    if (typeof item !== "number" || !Number.isFinite(item)) return null;
    out[key] = item;
  }
  return out;
}

function emptyCollections(): BackupCollections {
  return {
    clients: [],
    suppliers: [],
    ingredients: [],
    recipes: [],
    events: [],
    quotes: [],
    payments: [],
    shoppingLists: [],
    teamUsers: [],
    teamSessions: [],
    teamRecovery: null,
    ingredientPrices: [],
    stockMovements: [],
    purchaseOrders: [],
    seq: {},
    companySettings: null,
  };
}

function maxId(rows: unknown[]): number {
  let max = 0;
  for (const row of rows) {
    if (!isPlainObject(row) || typeof row.id !== "number" || !Number.isFinite(row.id)) continue;
    if (row.id > max) max = row.id;
  }
  return max;
}

function paymentsFromQuotes(quotes: unknown[]): unknown[] {
  const out: unknown[] = [];
  for (const quote of quotes) {
    if (!isPlainObject(quote) || !Array.isArray(quote.payments)) continue;
    for (const payment of quote.payments) {
      if (!isPlainObject(payment)) continue;
      const copy = stripSecrets(copyRecord(payment));
      if (copy.quoteId == null && typeof quote.id === "number") copy.quoteId = quote.id;
      out.push(copy);
    }
  }
  return out;
}

function pricesFromIngredients(ingredients: unknown[]): unknown[] {
  const out: unknown[] = [];
  for (const ingredient of ingredients) {
    if (!isPlainObject(ingredient) || !Array.isArray(ingredient.priceHistory)) continue;
    for (const price of ingredient.priceHistory) {
      if (!isPlainObject(price)) continue;
      out.push(
        stripSecrets({
          id: price.id,
          ingredientId: ingredient.id,
          unitPrice: price.unitPrice,
          recordedAt: price.recordedAt,
        }),
      );
    }
  }
  return out;
}

function withoutPriceHistory(ingredients: unknown[]): unknown[] {
  return ingredients.map((ingredient) => {
    if (!isPlainObject(ingredient) || !("priceHistory" in ingredient)) return ingredient;
    const copy = copyRecord(ingredient);
    delete copy.priceHistory;
    return copy;
  });
}

function inferSeq(collections: BackupCollections): Record<string, number> {
  const seq: Record<string, number> = {};
  const pairs: Array<[string, unknown[]]> = [
    ["clients", collections.clients],
    ["suppliers", collections.suppliers],
    ["ingredients", collections.ingredients],
    ["recipes", collections.recipes],
    ["events", collections.events],
    ["quotes", collections.quotes],
    ["quotePayments", collections.payments],
    ["shoppingLists", collections.shoppingLists],
    ["teamUsers", collections.teamUsers],
    ["ingredientPrices", collections.ingredientPrices],
    ["stockMovements", collections.stockMovements],
    ["purchaseOrders", collections.purchaseOrders],
  ];
  for (const [name, rows] of pairs) {
    const n = maxId(rows);
    if (n > 0) seq[name] = n;
  }
  let itemMax = 0;
  for (const order of collections.purchaseOrders) {
    if (!isPlainObject(order) || !Array.isArray(order.items)) continue;
    itemMax = Math.max(itemMax, maxId(order.items));
  }
  if (itemMax > 0) seq.purchaseOrderItems = itemMax;
  return seq;
}

function takeArray(source: Record<string, unknown>, key: string, label: string): unknown[] {
  if (!(key in source) || source[key] == null) return [];
  const list = asArray(source[key]);
  if (!list) throw new Error(`«${label}» no es una lista.`);
  return stripSecrets(list);
}

function takeSettings(value: unknown): Record<string, unknown> | null {
  if (value == null) return null;
  const settings = asNullable(stripSecrets(value));
  if (settings === undefined) throw new Error("«Datos de empresa» no es válido.");
  return settings;
}

/** Arma colecciones completas desde la API activa (puede venir parcial). */
export function normalizeBackupCollections(
  input: unknown,
  companySettings?: BackupCollections["companySettings"],
): BackupCollections {
  if (!isPlainObject(input)) throw new Error("El respaldo no incluye las colecciones.");
  if ("seq" in input && input.seq != null && asSeq(input.seq) == null) {
    throw new Error("«Contadores» no es válido.");
  }
  const collections = emptyCollections();
  collections.clients = takeArray(input, "clients", "Clientes");
  collections.suppliers = takeArray(input, "suppliers", "Proveedores");
  collections.ingredients = withoutPriceHistory(takeArray(input, "ingredients", "Ingredientes"));
  collections.recipes = takeArray(input, "recipes", "Recetas");
  collections.events = takeArray(input, "events", "Eventos");
  collections.quotes = takeArray(input, "quotes", "Cotizaciones");
  const derivedPayments = paymentsFromQuotes(collections.quotes);
  const listedPayments = takeArray(input, "payments", "Abonos");
  collections.payments = derivedPayments.length > 0 ? derivedPayments : listedPayments;
  collections.shoppingLists = takeArray(input, "shoppingLists", "Listas de compras");
  collections.teamUsers = takeArray(input, "teamUsers", "Equipo");
  collections.teamSessions = [];
  collections.teamRecovery = null;
  const listedPrices = takeArray(input, "ingredientPrices", "Precios");
  const derivedPrices = pricesFromIngredients(takeArray(input, "ingredients", "Ingredientes"));
  collections.ingredientPrices = listedPrices.length > 0 ? listedPrices : derivedPrices;
  collections.stockMovements = takeArray(input, "stockMovements", "Stock");
  collections.purchaseOrders = takeArray(input, "purchaseOrders", "Compras");
  collections.seq = asSeq(input.seq) ?? {};
  if (Object.keys(collections.seq).length === 0) collections.seq = inferSeq(collections);
  collections.companySettings =
    companySettings !== undefined ? takeSettings(companySettings) : takeSettings(input.companySettings);
  return collections;
}

function assignCollection(target: BackupCollections, key: SpecKey, value: unknown): string | null {
  const spec = SPECS.find((item) => item.key === key);
  if (!spec) return "El respaldo no es válido.";
  if (spec.kind === "array") {
    const list = asArray(value);
    if (!list) return `«${spec.label}» no es una lista.`;
    target[key] = list as never;
    return null;
  }
  if (spec.kind === "record") {
    const seq = asSeq(value);
    if (!seq) return `«${spec.label}» no es válido.`;
    target.seq = seq;
    return null;
  }
  const nullable = asNullable(value);
  if (nullable === undefined) return `«${spec.label}» no es válido.`;
  if (key === "teamRecovery") target.teamRecovery = nullable;
  if (key === "companySettings") target.companySettings = nullable;
  return null;
}

function parseFileCollections(
  value: unknown,
): { ok: true; collections: BackupCollections } | { ok: false; error: string } {
  if (!isPlainObject(value)) return { ok: false, error: "El respaldo no incluye las colecciones." };
  for (const key of Object.keys(value)) {
    if (!BACKUP_COLLECTION_KEYS.includes(key as SpecKey)) {
      return { ok: false, error: `«${key}» no es una colección de este respaldo.` };
    }
  }
  const collections = emptyCollections();
  for (const spec of SPECS) {
    if (!(spec.key in value)) {
      if (spec.key === "payments") continue;
      return { ok: false, error: `Falta «${spec.label}».` };
    }
    const error = assignCollection(collections, spec.key, value[spec.key]);
    if (error) return { ok: false, error };
  }
  return { ok: true, collections: redactCollections(collections) };
}

function redactCollections(collections: BackupCollections): BackupCollections {
  const stripped = stripSecrets(collections);
  const payments = paymentsFromQuotes(stripped.quotes);
  return {
    ...stripped,
    payments: payments.length > 0 ? payments : stripped.payments,
    teamSessions: [],
    teamRecovery: null,
  };
}

export function validateBackup(json: string): BackupValidation {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return { ok: false, error: "El archivo no es JSON válido." };
  }
  if (!isPlainObject(parsed) || parsed.format !== BACKUP_FORMAT) {
    return { ok: false, error: "El archivo no es un respaldo válido." };
  }
  if (parsed.version !== BACKUP_VERSION) {
    return {
      ok: false,
      error: "Este archivo es de otra versión del respaldo. Descarga uno nuevo desde Ajustes.",
    };
  }
  if (typeof parsed.exportedAt !== "string" || !EXPORTED_AT.test(parsed.exportedAt)) {
    return { ok: false, error: "El respaldo no tiene una fecha válida." };
  }
  const collections = parseFileCollections(parsed.collections);
  if (!collections.ok) return collections;
  return {
    ok: true,
    backup: {
      format: BACKUP_FORMAT,
      version: BACKUP_VERSION,
      exportedAt: parsed.exportedAt,
      collections: collections.collections,
    },
  };
}

export function serializeBackup(collections: BackupCollections, exportedAt: string): string {
  const safe = normalizeBackupCollections(collections, collections.companySettings);
  const file = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt,
    collections: safe,
  };
  const check = validateBackup(JSON.stringify(file));
  if (!check.ok) throw new Error(check.error);
  return JSON.stringify(check.backup, null, 2);
}

function readRaw(storage: BackupStorage, key: string): string | null {
  try {
    return storage.getItem(key);
  } catch {
    throw new Error("No se pudo leer el almacenamiento local.");
  }
}

function readRawObject(storage: BackupStorage, key: string): Record<string, unknown> | null {
  const raw = readRaw(storage, key);
  if (raw == null || raw.trim() === "") return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return isPlainObject(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

function readSettings(storage: BackupStorage): Record<string, unknown> | null {
  const raw = readRaw(storage, SETTINGS_KEY);
  if (raw == null || raw.trim() === "") return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("No se pudo leer «Datos de empresa».");
  }
  if (parsed === null) return null;
  const settings = asNullable(parsed);
  if (settings === undefined) throw new Error("No se pudo leer «Datos de empresa».");
  return settings;
}

export function readStoredCompanySettings(storage: BackupStorage): BackupCollections["companySettings"] {
  const settings = readSettings(storage);
  return settings ? stripSecrets(settings) : null;
}

function readStoreCollections(storage: BackupStorage): BackupCollections {
  const collections = emptyCollections();
  const raw = readRaw(storage, LOCAL_STORE_KEY);
  if (raw == null || raw.trim() === "") return collections;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("No se pudo leer el almacenamiento local.");
  }
  if (!isPlainObject(parsed)) throw new Error("No se pudo leer el almacenamiento local.");
  for (const key of Object.keys(parsed)) {
    if (!STORE_KEYS.has(key)) throw new Error("Hay datos locales que esta versión no reconoce.");
  }
  for (const spec of SPECS) {
    if (spec.key === "companySettings" || !(spec.key in parsed)) continue;
    const error = assignCollection(collections, spec.key, parsed[spec.key]);
    if (error) throw new Error(`No se pudo leer «${spec.label}».`);
  }
  if (collections.payments.length === 0) collections.payments = paymentsFromQuotes(collections.quotes);
  return collections;
}

export function readBackupCollections(storage: BackupStorage): BackupCollections {
  const collections = readStoreCollections(storage);
  collections.companySettings = readStoredCompanySettings(storage);
  return collections;
}

function writeRaw(storage: BackupStorage, key: string, value: string): void {
  try {
    storage.setItem(key, value);
  } catch {
    throw new Error("No se pudo guardar el respaldo.");
  }
}

function userEmail(value: Record<string, unknown>): string {
  return typeof value.email === "string" ? value.email.trim().toLowerCase() : "";
}

function mergeUsers(current: unknown, incoming: unknown[]): { users: unknown[]; keptLocal: boolean } {
  const prev = Array.isArray(current) ? current.filter(isPlainObject) : [];
  const merged = incoming.map((user) => {
    const clean = stripSecrets(isPlainObject(user) ? copyRecord(user) : user);
    if (!isPlainObject(clean)) return clean;
    const email = userEmail(clean);
    const match = email ? prev.find((row) => userEmail(row) === email) : undefined;
    if (!match) return clean;
    const out = copyRecord(clean);
    for (const field of USER_SECRET_FIELDS) {
      if (match[field] != null) out[field] = match[field];
    }
    return out;
  });
  const seen = new Set(
    merged.filter(isPlainObject).map((row) => userEmail(row)).filter((email) => email !== ""),
  );
  let keptLocal = false;
  for (const row of prev) {
    const email = userEmail(row);
    if (!email || seen.has(email)) continue;
    merged.push(row);
    seen.add(email);
    keptLocal = true;
  }
  return { users: merged, keptLocal };
}

function attachPayments(quotes: unknown[], payments: unknown[]): unknown[] {
  if (!payments.length) return quotes;
  return quotes.map((quote) => {
    if (!isPlainObject(quote)) return quote;
    if (Array.isArray(quote.payments) && quote.payments.length > 0) return quote;
    const mine = payments.filter(
      (payment) => isPlainObject(payment) && payment.quoteId === quote.id,
    );
    return mine.length ? { ...quote, payments: mine } : quote;
  });
}

function writeCollections(collections: BackupCollections, storage: BackupStorage): void {
  const current = readRawObject(storage, LOCAL_STORE_KEY);
  const mergedUsers = mergeUsers(current?.teamUsers, collections.teamUsers);
  const teamUsers = mergedUsers.users;
  const seq = { ...collections.seq };
  const userMax = maxId(teamUsers);
  if (mergedUsers.keptLocal && (seq.teamUsers ?? 0) < userMax) seq.teamUsers = userMax;
  const store = {
    clients: collections.clients,
    suppliers: collections.suppliers,
    ingredients: collections.ingredients,
    recipes: collections.recipes,
    events: collections.events,
    quotes: attachPayments(collections.quotes, collections.payments),
    shoppingLists: collections.shoppingLists,
    teamUsers,
    teamSessions: Array.isArray(current?.teamSessions) ? current.teamSessions : [],
    teamRecovery: isPlainObject(current?.teamRecovery) ? current.teamRecovery : null,
    ingredientPrices: collections.ingredientPrices,
    stockMovements: collections.stockMovements,
    purchaseOrders: collections.purchaseOrders,
    seq,
  };
  writeRaw(storage, LOCAL_STORE_KEY, JSON.stringify(store));
  if (collections.companySettings == null) {
    try {
      storage.removeItem(SETTINGS_KEY);
    } catch {
      throw new Error("No se pudo guardar el respaldo.");
    }
    return;
  }
  writeRaw(storage, SETTINGS_KEY, JSON.stringify(stripSecrets(collections.companySettings)));
}

export function restoreBackupJson(
  json: string,
  storage: BackupStorage,
): { ok: true } | { ok: false; error: string } {
  const result = validateBackup(json);
  if (!result.ok) return result;
  writeCollections(result.backup.collections, storage);
  return { ok: true };
}

export function collectionCounts(collections: BackupCollections): CollectionCount[] {
  return SPECS.map((spec) => {
    const value = collections[spec.key];
    const count = Array.isArray(value)
      ? value.length
      : value == null
        ? 0
        : spec.kind === "record"
          ? Object.keys(value).length
          : 1;
    return { key: spec.key, label: spec.label, count };
  });
}

export function collectionsHaveBusinessData(collections: BackupCollections): boolean {
  return collectionCounts(collections).some((row) => !BUSINESS_IGNORE.has(row.key) && row.count > 0);
}

export function describeRestore(
  current: BackupCollections | null,
  incoming: BackupCollections,
  when: string,
): string {
  const counts = collectionCounts(incoming)
    .filter((row) => !QUIET_KEYS.has(row.key))
    .map((row) => `${row.label}: ${row.count}`)
    .join(". ");
  const unread = current ? "" : " No se pudieron leer los datos actuales.";
  return `¿Reemplazar los datos de este dispositivo con el respaldo del ${when}? ${counts}.${unread} Antes se descarga una copia de lo que hay ahora. Las contraseñas de este dispositivo se mantienen. Esta acción no se puede deshacer.`;
}

function parseTime(value: string | null): number | null {
  if (!value) return null;
  const time = Date.parse(value);
  return Number.isFinite(time) ? time : null;
}

export function backupReminderDue(input: BackupReminderInput): boolean {
  if (!input.hasData) return false;
  const last = parseTime(input.lastBackupAt);
  const since = parseTime(input.dataSince);
  const anchor = last ?? since;
  if (anchor == null) return false;
  if (input.now - anchor <= BACKUP_REMINDER_MS) return false;
  const dismissed = parseTime(input.dismissedAt);
  if (dismissed != null && input.now - dismissed <= BACKUP_REMINDER_MS) return false;
  return true;
}

export function noteBackupDataSeen(storage: BackupStorage, nowIso: string, hasData: boolean): void {
  if (!hasData) return;
  if (storage.getItem(BACKUP_DATA_SINCE_KEY)) return;
  storage.setItem(BACKUP_DATA_SINCE_KEY, nowIso);
}

export function recordBackupDownloaded(storage: BackupStorage, iso: string): void {
  storage.setItem(LAST_BACKUP_AT_KEY, iso);
  try {
    storage.removeItem(BACKUP_REMINDER_DISMISS_KEY);
  } catch {
    /* el aviso vuelve a mirar la fecha del respaldo */
  }
}

export function dismissBackupReminder(storage: BackupStorage, iso: string): void {
  storage.setItem(BACKUP_REMINDER_DISMISS_KEY, iso);
}
