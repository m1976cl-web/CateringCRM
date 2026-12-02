import { describe, expect, it } from "vitest";
import {
  BACKUP_COLLECTION_KEYS,
  BACKUP_DATA_SINCE_KEY,
  BACKUP_REMINDER_DISMISS_KEY,
  BACKUP_REMINDER_MS,
  LAST_BACKUP_AT_KEY,
  backupReminderDue,
  describeRestore,
  dismissBackupReminder,
  normalizeBackupCollections,
  noteBackupDataSeen,
  readBackupCollections,
  recordBackupDownloaded,
  restoreBackupJson,
  serializeBackup,
  validateBackup,
  type BackupCollections,
  type BackupStorage,
} from "./backup";
import { LOCAL_STORE_KEY } from "./localStore";
import { TOKEN_KEY } from "./session";
import { SETTINGS_KEY } from "./settings";
import { RUNTIME_KEY } from "./supabase";

/** Datos de prueba. No son registros reales del CRM. */
const EXPORTED_AT = "2026-01-15T12:00:00.000Z";

function fixtureCollections(): BackupCollections {
  return {
    clients: [{ id: 1, name: "Cliente de prueba" }],
    suppliers: [],
    ingredients: [{ id: 1, name: "Ingrediente de prueba" }],
    recipes: [],
    events: [{ id: 1, title: "Evento de prueba" }],
    quotes: [],
    payments: [],
    shoppingLists: [],
    teamUsers: [{ id: 1, email: "prueba@example.test", name: "Usuario de prueba" }],
    teamSessions: [],
    teamRecovery: null,
    ingredientPrices: [],
    stockMovements: [],
    purchaseOrders: [],
    seq: { clients: 1 },
    companySettings: { companyName: "Empresa de prueba" },
  };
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

class MemoryStorage implements BackupStorage {
  items = new Map<string, string>();
  writes = 0;

  getItem(key: string): string | null {
    return this.items.has(key) ? (this.items.get(key) as string) : null;
  }

  setItem(key: string, value: string): void {
    this.writes += 1;
    this.items.set(key, value);
  }

  removeItem(key: string): void {
    this.writes += 1;
    this.items.delete(key);
  }
}

function seedDevice(storage: MemoryStorage, collections: BackupCollections): void {
  const { companySettings, ...store } = collections;
  storage.setItem(LOCAL_STORE_KEY, JSON.stringify(store));
  if (companySettings) storage.setItem(SETTINGS_KEY, JSON.stringify(companySettings));
  storage.writes = 0;
}

describe("serializeBackup", () => {
  it("incluye versión, fecha y todas las colecciones", () => {
    const json = serializeBackup(fixtureCollections(), EXPORTED_AT);
    const parsed = JSON.parse(json) as {
      format: string;
      version: number;
      exportedAt: string;
      collections: Record<string, unknown>;
    };

    expect(parsed.format).toBe("cateringcrm-backup");
    expect(parsed.version).toBe(1);
    expect(parsed.exportedAt).toBe(EXPORTED_AT);
    expect(Object.keys(parsed.collections).sort()).toEqual([...BACKUP_COLLECTION_KEYS].sort());
    expect(parsed.collections.clients).toEqual([{ id: 1, name: "Cliente de prueba" }]);
    expect(json).not.toContain("token-de-prueba");
    expect(json).not.toContain("clave-de-prueba");
  });
});

describe("validateBackup", () => {
  it("acepta un respaldo serializado y no escribe almacenamiento", () => {
    const storage = new MemoryStorage();
    seedDevice(storage, fixtureCollections());
    storage.setItem(TOKEN_KEY, "token-de-prueba");
    storage.setItem(RUNTIME_KEY, JSON.stringify({ url: "https://example.test", anonKey: "clave-de-prueba" }));
    storage.writes = 0;

    const json = serializeBackup(readBackupCollections(storage), EXPORTED_AT);
    expect(storage.writes).toBe(0);
    expect(json).not.toContain("token-de-prueba");
    expect(json).not.toContain("clave-de-prueba");

    const result = validateBackup(json);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.backup.collections.clients).toEqual([{ id: 1, name: "Cliente de prueba" }]);
    expect(result.backup.collections.companySettings).toEqual({ companyName: "Empresa de prueba" });
    expect(storage.writes).toBe(0);
  });

  it("rechaza JSON, formato, versión y colecciones inválidas", () => {
    expect(validateBackup("{")).toEqual({ ok: false, error: "El archivo no es JSON válido." });
    expect(validateBackup("null")).toEqual({ ok: false, error: "El archivo no es un respaldo válido." });
    expect(validateBackup(JSON.stringify({ format: "otro", version: 1, exportedAt: EXPORTED_AT, collections: {} }))).toEqual({
      ok: false,
      error: "El archivo no es un respaldo válido.",
    });

    const base = JSON.parse(serializeBackup(emptyCollections(), EXPORTED_AT)) as Record<string, unknown>;
    expect(validateBackup(JSON.stringify({ ...base, version: 2 }))).toEqual({
      ok: false,
      error: "Este archivo es de otra versión del respaldo. Descarga uno nuevo desde Ajustes.",
    });
    expect(validateBackup(JSON.stringify({ ...base, version: "1" }))).toEqual({
      ok: false,
      error: "Este archivo es de otra versión del respaldo. Descarga uno nuevo desde Ajustes.",
    });
    expect(validateBackup(JSON.stringify({ ...base, exportedAt: "ayer" }))).toEqual({
      ok: false,
      error: "El respaldo no tiene una fecha válida.",
    });

    const collections = { ...(base.collections as Record<string, unknown>) };
    delete collections.clients;
    expect(validateBackup(JSON.stringify({ ...base, collections }))).toEqual({
      ok: false,
      error: "Falta «Clientes».",
    });
    expect(
      validateBackup(JSON.stringify({ ...base, collections: { ...(base.collections as object), clients: {} } })),
    ).toEqual({ ok: false, error: "«Clientes» no es una lista." });
    expect(
      validateBackup(
        JSON.stringify({ ...base, collections: { ...(base.collections as object), notas: [] } }),
      ),
    ).toEqual({ ok: false, error: "«notas» no es una colección de este respaldo." });
    expect(
      validateBackup(
        JSON.stringify({ ...base, collections: { ...(base.collections as object), seq: { clients: "1" } } }),
      ),
    ).toEqual({ ok: false, error: "«Contadores» no es válido." });
    expect(
      validateBackup(
        JSON.stringify({ ...base, collections: { ...(base.collections as object), teamRecovery: [] } }),
      ),
    ).toEqual({ ok: false, error: "«Recuperación» no es válido." });
  });
});

describe("restoreBackupJson", () => {
  it("restaura colecciones y deja intactas la sesión y la clave de Supabase", () => {
    const storage = new MemoryStorage();
    seedDevice(storage, emptyCollections());
    storage.setItem(TOKEN_KEY, "token-de-prueba");
    storage.setItem(RUNTIME_KEY, JSON.stringify({ anonKey: "clave-de-prueba" }));
    storage.writes = 0;

    const json = serializeBackup(fixtureCollections(), EXPORTED_AT);
    const result = restoreBackupJson(json, storage);
    expect(result).toEqual({ ok: true });

    const restored = readBackupCollections(storage);
    expect(restored).toEqual(fixtureCollections());
    const store = JSON.parse(storage.getItem(LOCAL_STORE_KEY) as string) as Record<string, unknown>;
    expect(store.companySettings).toBeUndefined();
    expect(storage.getItem(TOKEN_KEY)).toBe("token-de-prueba");
    expect(storage.getItem(RUNTIME_KEY)).toContain("clave-de-prueba");
  });

  it("borra los datos de empresa si el respaldo no los trae", () => {
    const storage = new MemoryStorage();
    seedDevice(storage, fixtureCollections());
    const json = serializeBackup(emptyCollections(), EXPORTED_AT);
    expect(restoreBackupJson(json, storage)).toEqual({ ok: true });
    expect(storage.getItem(SETTINGS_KEY)).toBeNull();
    expect(readBackupCollections(storage).clients).toEqual([]);
  });

  it("no toca los datos si el archivo no es válido", () => {
    const storage = new MemoryStorage();
    seedDevice(storage, fixtureCollections());
    storage.setItem(TOKEN_KEY, "token-de-prueba");
    const before = storage.getItem(LOCAL_STORE_KEY);

    for (const bad of ["{", "null", JSON.stringify({ format: "cateringcrm-backup", version: 2 })]) {
      const writes = storage.writes;
      const result = restoreBackupJson(bad, storage);
      expect(result.ok).toBe(false);
      expect(storage.writes).toBe(writes);
      expect(storage.getItem(LOCAL_STORE_KEY)).toBe(before);
      expect(storage.getItem(TOKEN_KEY)).toBe("token-de-prueba");
      expect(readBackupCollections(storage).clients).toEqual([{ id: 1, name: "Cliente de prueba" }]);
    }
  });

  it("describe el reemplazo sin escribir", () => {
    const storage = new MemoryStorage();
    const text = describeRestore(emptyCollections(), fixtureCollections(), "15 ene 2026");
    expect(text).toContain("15 ene 2026");
    expect(text).toContain("Clientes: 1");
    expect(text).toContain("Abonos: 0");
    expect(text).toContain("Esta acción no se puede deshacer.");
    expect(text).not.toContain("Contadores");
    expect(text).not.toContain("Sesiones");
    expect(storage.writes).toBe(0);
    expect(
      describeRestore(null, fixtureCollections(), "15 ene 2026"),
    ).toContain("No se pudieron leer los datos actuales.");
  });
});

describe("campos de la cotización", () => {
  it("exporta y restaura la cotización completa, incluidos abonos y vigencia", () => {
    const quote = {
      id: 4,
      eventId: 1,
      quoteNumber: "COT-2026-004",
      quoteDate: EXPORTED_AT,
      items: [{ description: "Cena de prueba", quantity: 2, unitPrice: 10000 }],
      total: 20000,
      notes: "Incluye postre",
      status: "enviada",
      depositAmount: 5000,
      foodCost: 8000,
      payments: [
        { id: 8, amount: 5000, paidAt: EXPORTED_AT, method: "transferencia", notes: "Anticipo" },
      ],
      version: 2,
      parentQuoteId: 3,
      publicToken: "enlace-publico",
      dueDate: EXPORTED_AT,
      validUntil: EXPORTED_AT,
      lastContactedAt: EXPORTED_AT,
      createdAt: EXPORTED_AT,
      updatedAt: EXPORTED_AT,
    };
    const collections = fixtureCollections();
    collections.quotes = [quote];
    const json = serializeBackup(collections, EXPORTED_AT);
    const parsed = JSON.parse(json) as { collections: BackupCollections };
    expect(parsed.collections.quotes).toEqual([quote]);
    expect(parsed.collections.payments).toEqual([
      {
        id: 8,
        amount: 5000,
        paidAt: EXPORTED_AT,
        method: "transferencia",
        notes: "Anticipo",
        quoteId: 4,
      },
    ]);

    const storage = new MemoryStorage();
    seedDevice(storage, emptyCollections());
    expect(restoreBackupJson(json, storage)).toEqual({ ok: true });
    expect(readBackupCollections(storage).quotes).toEqual([quote]);
  });
});

describe("secretos y respaldo de la API", () => {
  it("exporta e importa sin hashes, tokens, códigos ni claves", () => {
    const storage = new MemoryStorage();
    const source = fixtureCollections();
    source.teamUsers = [
      {
        id: 1,
        email: "prueba@example.test",
        name: "Usuario de prueba",
        passwordSalt: "sal-secreta",
        passwordHash: "hash-secreto",
        recoverySalt: "sal-recuperacion",
        recoveryHash: "hash-recuperacion",
      },
    ];
    source.teamSessions = [{ id: 1, userId: 1, tokenHash: "tokenhash-secreto", expiresAt: EXPORTED_AT }];
    source.teamRecovery = { salt: "sal-codigo", hash: "hash-codigo" };
    source.quotes = [
      {
        id: 4,
        publicToken: "enlace-publico",
        recoveryCode: "codigo-recuperacion",
        payments: [{ id: 8, amount: 500, paidAt: EXPORTED_AT, method: "efectivo", notes: null }],
      },
    ];
    source.companySettings = { companyName: "Empresa de prueba", anonKey: "clave-de-prueba" };
    seedDevice(storage, source);
    storage.setItem(TOKEN_KEY, "token-de-prueba");
    storage.setItem(RUNTIME_KEY, JSON.stringify({ anonKey: "clave-de-prueba" }));

    const json = serializeBackup(readBackupCollections(storage), EXPORTED_AT);
    for (const secret of [
      "hash-secreto",
      "sal-secreta",
      "hash-recuperacion",
      "sal-recuperacion",
      "tokenhash-secreto",
      "hash-codigo",
      "sal-codigo",
      "clave-de-prueba",
      "token-de-prueba",
      "codigo-recuperacion",
    ]) {
      expect(json).not.toContain(secret);
    }
    expect(json).toContain("enlace-publico");
    const parsed = JSON.parse(json) as { collections: BackupCollections };
    expect(parsed.collections.payments).toEqual([
      { id: 8, amount: 500, paidAt: EXPORTED_AT, method: "efectivo", notes: null, quoteId: 4 },
    ]);
    expect(parsed.collections.teamSessions).toEqual([]);
    expect(parsed.collections.teamRecovery).toBeNull();

    expect(restoreBackupJson(json, storage)).toEqual({ ok: true });
    const raw = JSON.parse(storage.getItem(LOCAL_STORE_KEY) as string) as {
      teamUsers: Array<{ passwordHash?: string }>;
      teamSessions: Array<{ tokenHash?: string }>;
      teamRecovery: { hash?: string } | null;
    };
    expect(raw.teamUsers[0]?.passwordHash).toBe("hash-secreto");
    expect(raw.teamSessions[0]?.tokenHash).toBe("tokenhash-secreto");
    expect(raw.teamRecovery?.hash).toBe("hash-codigo");
    expect(storage.getItem(TOKEN_KEY)).toBe("token-de-prueba");
    expect(storage.getItem(RUNTIME_KEY)).toContain("clave-de-prueba");

    const clean = new MemoryStorage();
    seedDevice(clean, emptyCollections());
    expect(restoreBackupJson(json, clean)).toEqual({ ok: true });
    const cleanRaw = storageText(clean);
    expect(cleanRaw).not.toContain("hash-secreto");
    expect(cleanRaw).not.toContain("tokenhash-secreto");
    expect(cleanRaw).not.toContain("clave-de-prueba");
    expect(readBackupCollections(clean).clients).toEqual([{ id: 1, name: "Cliente de prueba" }]);
    expect(readBackupCollections(clean).payments).toHaveLength(1);
  });

  it("arma el archivo desde listas de la API y rechaza uno inválido", () => {
    const collections = normalizeBackupCollections({
      clients: [{ id: 3, name: "Cliente de prueba", passwordHash: "hash-secreto" }],
      ingredients: [
        {
          id: 2,
          name: "Ingrediente de prueba",
          priceHistory: [{ id: 9, unitPrice: 10, recordedAt: EXPORTED_AT }],
        },
      ],
      quotes: [
        {
          id: 4,
          payments: [{ id: 8, amount: 500, paidAt: EXPORTED_AT, method: "efectivo", notes: null }],
          publicToken: "enlace-publico",
        },
      ],
      teamUsers: [{ id: 1, email: "prueba@example.test", name: "Ana", passwordHash: "hash-secreto" }],
      teamSessions: [{ tokenHash: "tokenhash-secreto" }],
      teamRecovery: { recoveryCode: "codigo-recuperacion" },
      companySettings: { companyName: "Empresa de prueba", anonKey: "clave-de-prueba" },
      seq: {},
    });
    const json = serializeBackup(collections, EXPORTED_AT);
    expect(json).not.toContain("hash-secreto");
    expect(json).not.toContain("tokenhash-secreto");
    expect(json).not.toContain("clave-de-prueba");
    expect(json).not.toContain("codigo-recuperacion");
    expect(json).toContain("enlace-publico");
    const parsed = JSON.parse(json) as { collections: BackupCollections };
    expect(parsed.collections.ingredientPrices).toEqual([
      { id: 9, ingredientId: 2, unitPrice: 10, recordedAt: EXPORTED_AT },
    ]);
    expect(parsed.collections.payments).toHaveLength(1);
    expect(parsed.collections.seq.clients).toBe(3);
    expect(parsed.collections.seq.quotePayments).toBe(8);

    const storage = new MemoryStorage();
    seedDevice(storage, emptyCollections());
    expect(restoreBackupJson(json, storage)).toEqual({ ok: true });
    const restored = readBackupCollections(storage);
    expect(restored.clients).toEqual([{ id: 3, name: "Cliente de prueba" }]);
    expect(restored.ingredients).toEqual([{ id: 2, name: "Ingrediente de prueba" }]);
    expect(restored.payments).toHaveLength(1);
    expect(JSON.stringify(restored)).not.toContain("hash-secreto");

    const legacy = JSON.parse(json) as { collections: Record<string, unknown> };
    delete legacy.collections.payments;
    const legacyResult = validateBackup(JSON.stringify(legacy));
    expect(legacyResult.ok).toBe(true);
    if (legacyResult.ok) expect(legacyResult.backup.collections.payments).toHaveLength(1);

    const dirty = JSON.parse(json) as { collections: { teamUsers: Array<Record<string, unknown>> } };
    dirty.collections.teamUsers[0].passwordHash = "hash-secreto";
    const checked = validateBackup(JSON.stringify(dirty));
    expect(checked.ok).toBe(true);
    expect(JSON.stringify(checked)).not.toContain("hash-secreto");
    expect(restoreBackupJson("{", storage).ok).toBe(false);
    expect(readBackupCollections(storage).clients).toEqual([{ id: 3, name: "Cliente de prueba" }]);
  });
});

describe("aviso de respaldo", () => {
  const day = 24 * 60 * 60 * 1000;

  it("no aparece sin datos, ni antes de 7 días, y se puede descartar", () => {
    const storage = new MemoryStorage();
    const start = Date.parse("2026-01-01T00:00:00.000Z");
    noteBackupDataSeen(storage, new Date(start).toISOString(), false);
    expect(storage.getItem(BACKUP_DATA_SINCE_KEY)).toBeNull();
    expect(
      backupReminderDue({
        now: start + 8 * day,
        lastBackupAt: null,
        dismissedAt: null,
        dataSince: null,
        hasData: false,
      }),
    ).toBe(false);

    noteBackupDataSeen(storage, new Date(start).toISOString(), true);
    const since = storage.getItem(BACKUP_DATA_SINCE_KEY);
    expect(
      backupReminderDue({
        now: start + 6 * day,
        lastBackupAt: null,
        dismissedAt: null,
        dataSince: since,
        hasData: true,
      }),
    ).toBe(false);
    expect(
      backupReminderDue({
        now: start + BACKUP_REMINDER_MS + 1000,
        lastBackupAt: null,
        dismissedAt: null,
        dataSince: since,
        hasData: true,
      }),
    ).toBe(true);

    const later = new Date(start + 8 * day).toISOString();
    dismissBackupReminder(storage, later);
    expect(
      backupReminderDue({
        now: start + 9 * day,
        lastBackupAt: null,
        dismissedAt: storage.getItem(BACKUP_REMINDER_DISMISS_KEY),
        dataSince: since,
        hasData: true,
      }),
    ).toBe(false);

    recordBackupDownloaded(storage, new Date(start + 10 * day).toISOString());
    expect(storage.getItem(BACKUP_REMINDER_DISMISS_KEY)).toBeNull();
    expect(storage.getItem(LAST_BACKUP_AT_KEY)).toBe(new Date(start + 10 * day).toISOString());
    expect(
      backupReminderDue({
        now: start + 12 * day,
        lastBackupAt: storage.getItem(LAST_BACKUP_AT_KEY),
        dismissedAt: null,
        dataSince: since,
        hasData: true,
      }),
    ).toBe(false);
    expect(
      backupReminderDue({
        now: start + 10 * day + BACKUP_REMINDER_MS + 1000,
        lastBackupAt: storage.getItem(LAST_BACKUP_AT_KEY),
        dismissedAt: null,
        dataSince: since,
        hasData: true,
      }),
    ).toBe(true);
  });
});

function storageText(storage: MemoryStorage): string {
  return [...storage.items.values()].join("\n");
}
