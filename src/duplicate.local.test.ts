import { beforeEach, describe, expect, it } from "vitest";
import { LOCAL_STORE_KEY, local } from "./localStore";

/** Datos de prueba. No son registros del CRM. */
class MemoryStorage {
  items = new Map<string, string>();
  getItem(key: string) {
    return this.items.has(key) ? (this.items.get(key) as string) : null;
  }
  setItem(key: string, value: string) {
    this.items.set(key, value);
  }
  removeItem(key: string) {
    this.items.delete(key);
  }
}

function readStore() {
  return JSON.parse(localStorage.getItem(LOCAL_STORE_KEY) as string) as {
    events: Array<{ id: number; eventDate: string; status: string; stockConsumed?: boolean }>;
    quotes: Array<{
      id: number;
      eventId: number;
      status: string;
      version: number;
      parentQuoteId: number | null;
      publicToken: string | null;
      depositAmount: number;
      payments: unknown[];
      dueDate: string | null;
      lastContactedAt: string | null;
      items: Array<{ description: string; quantity: number; unitPrice: number }>;
      foodCost: number;
    }>;
    shoppingLists: Array<Record<string, unknown> & { eventId: number }>;
  };
}

describe("copia en el almacén local", () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, "localStorage", {
      value: new MemoryStorage(),
      configurable: true,
    });
  });

  it("duplica el evento y la cotización limpiando fecha, abonos, enlace y versión", async () => {
    const client = await local.createClient({ name: "Cliente de prueba" });
    const event = await local.createEvent({
      clientId: client.id,
      title: "Almuerzo de prueba",
      eventDate: "2026-06-12T16:00:00.000Z",
      location: "Sala norte",
      attendees: 40,
      status: "confirmado",
      notes: "Montar temprano",
      estimatedCost: 800000,
      services: ["almuerzo"],
      recipes: [{ recipeId: 9, serviceType: "almuerzo", portions: 40 }],
    });
    const quote = await local.createQuote({
      eventId: event.id,
      quoteNumber: "C-22",
      items: [{ description: "Almuerzo", quantity: 40, unitPrice: 12000 }],
      notes: "Incluye servicio",
      status: "aceptada",
      foodCost: 180000,
      payments: [
        {
          amount: 200000,
          paidAt: "2026-05-03T12:00:00.000Z",
          method: "transferencia",
          notes: "abono",
        },
      ],
      dueDate: "2026-06-12T16:00:00.000Z",
      validUntil: "2026-07-01",
    });

    const seeded = readStore();
    seeded.events[0].stockConsumed = true;
    seeded.quotes[0].version = 3;
    seeded.quotes[0].parentQuoteId = 8;
    seeded.quotes[0].publicToken = "enlace-origen";
    seeded.quotes[0].lastContactedAt = "2026-05-04T12:00:00.000Z";
    seeded.shoppingLists = [
      { eventId: event.id, id: 1, status: "pendiente", generatedAt: "2026-05-01T00:00:00.000Z", items: [] },
    ];
    localStorage.setItem(LOCAL_STORE_KEY, JSON.stringify(seeded));

    const copiedQuote = await local.copyQuote(quote.id);
    const copiedEvent = local.getEvent(copiedQuote.eventId);
    const again = local.getQuote(copiedQuote.id);
    const stored = readStore();
    const storedCopy = stored.quotes.find((row) => row.id === copiedQuote.id);

    expect(copiedQuote.id).not.toBe(quote.id);
    expect(copiedEvent.id).not.toBe(event.id);
    expect(copiedEvent.title).toBe("Almuerzo de prueba (copia)");
    expect(copiedEvent.eventDate).toBe("");
    expect(copiedEvent.status).toBe("borrador");
    expect(copiedEvent.stockConsumed).toBe(false);
    expect(copiedEvent.clientId).toBe(client.id);
    expect(copiedEvent.recipes.map((row) => ({ recipeId: row.recipeId, portions: row.portions }))).toEqual([
      { recipeId: 9, portions: 40 },
    ]);
    expect(copiedEvent.estimatedCost).toBe(800000);
    expect(copiedQuote.status).toBe("borrador");
    expect(copiedQuote.version).toBe(1);
    expect(copiedQuote.parentQuoteId).toBeNull();
    expect(copiedQuote.publicToken).toBeNull();
    expect(copiedQuote.payments).toEqual([]);
    expect(copiedQuote.depositAmount).toBe(0);
    expect(copiedQuote.dueDate).toBeNull();
    expect(copiedQuote.lastContactedAt).toBeNull();
    expect(copiedQuote.items).toEqual([{ description: "Almuerzo", quantity: 40, unitPrice: 12000 }]);
    expect(copiedQuote.foodCost).toBe(180000);
    expect(copiedQuote.quoteNumber).toBeNull();
    expect(copiedQuote.eventDate).toBe("");
    expect(again.publicToken).toBeNull();
    expect(storedCopy?.publicToken).toBeNull();
    expect(stored.shoppingLists).toHaveLength(1);
    expect(stored.shoppingLists[0].eventId).toBe(event.id);

    const originalEvent = local.getEvent(event.id);
    const originalQuote = local.getQuote(quote.id);
    expect(originalEvent.eventDate).toBe("2026-06-12T16:00:00.000Z");
    expect(originalEvent.status).toBe("confirmado");
    expect(originalQuote.publicToken).toBe("enlace-origen");
    expect(originalQuote.version).toBe(3);
    expect(originalQuote.payments).toHaveLength(1);
    expect(originalQuote.status).toBe("aceptada");

    const eventCopy = await local.duplicateEvent(event.id);
    expect(eventCopy.id).not.toBe(event.id);
    expect(eventCopy.title).toBe("Almuerzo de prueba (copia)");
    expect(eventCopy.eventDate).toBe("");
    expect(eventCopy.status).toBe("borrador");

    const eventCopyAgain = await local.duplicateEvent(eventCopy.id);
    expect(eventCopyAgain.title).toBe("Almuerzo de prueba (copia)");
    const quotesOnCopy = local.listQuotes().filter((row) => row.eventId === eventCopy.id);
    expect(quotesOnCopy).toHaveLength(1);
    expect(quotesOnCopy[0].version).toBe(1);
    expect(quotesOnCopy[0].publicToken).toBeNull();
    expect(quotesOnCopy[0].payments).toEqual([]);
    expect(quotesOnCopy[0].items[0].unitPrice).toBe(12000);
    expect(local.listQuotes().filter((row) => row.eventId === event.id)).toHaveLength(1);
  });
});
