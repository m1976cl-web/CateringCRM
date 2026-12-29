import { describe, expect, it } from "vitest";
import { COPY_CREATED_NOTICE, copyEventTitle, duplicateEvent, duplicateQuote } from "./duplicate";
import type { EventDuplicateSource, QuoteDuplicateSource } from "./duplicate";

/** Datos de prueba. No son registros del CRM. */
function eventSource(): EventDuplicateSource & { id: number; stockConsumed: boolean } {
  return {
    id: 14,
    clientId: 3,
    title: "Almuerzo de prueba",
    eventDate: "2026-06-12T16:00:00.000Z",
    location: "Sala norte",
    attendees: 40,
    status: "confirmado",
    dietaryRestrictions: "Sin mariscos",
    dietaryTags: ["mariscos"],
    setupTime: "09:00",
    serviceTime: "13:00",
    endTime: "16:00",
    venueContact: "Ana",
    venuePhone: "+56911111111",
    packingItems: [{ id: 1, label: "Vajilla", quantity: 40, packed: true }],
    expenses: [{ id: 2, description: "Transporte", amount: 25000, category: "transporte" }],
    staff: [{ id: 1, name: "Luis", role: "servicio", notes: "turno tarde" }],
    notes: "Montar antes del mediodía",
    estimatedCost: 800000,
    stockConsumed: true,
    services: ["almuerzo", "coffee_break"],
    recipes: [
      { recipeId: 9, serviceType: "almuerzo", portions: 40 },
      { recipeId: 4, serviceType: "coffee_break", portions: 40 },
    ],
  };
}

function quoteSource(): QuoteDuplicateSource & { id: number } {
  return {
    id: 22,
    eventId: 14,
    quoteNumber: "C-22",
    quoteDate: "2026-05-02T15:00:00.000Z",
    items: [
      { description: "Almuerzo", quantity: 40, unitPrice: 12000 },
      { description: "Coffee", quantity: 40, unitPrice: 2500 },
    ],
    notes: "Incluye servicio",
    status: "aceptada",
    depositAmount: 200000,
    foodCost: 180000,
    payments: [
      { id: 1, amount: 200000, paidAt: "2026-05-03T12:00:00.000Z", method: "transferencia", notes: "abono" },
    ],
    version: 3,
    parentQuoteId: 8,
    publicToken: "enlace-origen",
    dueDate: "2026-06-12T16:00:00.000Z",
    validUntil: "2026-05-20T00:00:00.000Z",
    lastContactedAt: "2026-05-04T12:00:00.000Z",
  };
}

describe("duplicateEvent", () => {
  it("conserva cliente, menú, cantidades y precios", () => {
    const source = eventSource();
    const copy = duplicateEvent(source);

    expect(copy.clientId).toBe(source.clientId);
    expect(copy.title).toBe("Almuerzo de prueba (copia)");
    expect(copy.location).toBe(source.location);
    expect(copy.attendees).toBe(source.attendees);
    expect(copy.services).toEqual(source.services);
    expect(copy.recipes).toEqual([
      { recipeId: 9, serviceType: "almuerzo", portions: 40 },
      { recipeId: 4, serviceType: "coffee_break", portions: 40 },
    ]);
    expect(copy.estimatedCost).toBe(800000);
    expect(copy.expenses).toEqual(source.expenses);
    expect(copy.notes).toBe(source.notes);
    expect(copy.dietaryRestrictions).toBe(source.dietaryRestrictions);
    expect(copy.dietaryTags).toEqual(source.dietaryTags);
    expect(copy.setupTime).toBe("09:00");
    expect(copy.serviceTime).toBe("13:00");
    expect(copy.endTime).toBe("16:00");
    expect(copy.venueContact).toBe("Ana");
    expect(copy.venuePhone).toBe("+56911111111");
    expect(copy.packingItems).toEqual(source.packingItems);
    expect(copy.staff).toEqual(source.staff);
  });

  it("deja la fecha vacía, en borrador, y no arrastra id ni stock consumido", () => {
    const source = eventSource();
    const copy = duplicateEvent(source);

    expect(copy.eventDate).toBe("");
    expect(copy.status).toBe("borrador");
    expect(copy.stockConsumed).toBe(false);
    expect(copy).not.toHaveProperty("id");
    expect(copy.services).not.toBe(source.services);
    expect(copy.recipes).not.toBe(source.recipes);
    expect(copy.recipes[0]).not.toBe(source.recipes[0]);
    expect(copy.expenses[0]).not.toBe(source.expenses[0]);
  });

  it("no modifica el evento de origen al editar la copia", () => {
    const source = eventSource();
    const copy = duplicateEvent(source);
    copy.recipes[0].portions = 1;
    copy.expenses[0].amount = 1;
    copy.dietaryTags.push("vegano");

    expect(source.recipes[0].portions).toBe(40);
    expect(source.expenses[0].amount).toBe(25000);
    expect(source.dietaryTags).toEqual(["mariscos"]);
    expect(source.eventDate).toBe("2026-06-12T16:00:00.000Z");
    expect(source.status).toBe("confirmado");
  });
});

describe("copyEventTitle", () => {
  it("agrega el sufijo una sola vez", () => {
    expect(copyEventTitle("Almuerzo de prueba")).toBe("Almuerzo de prueba (copia)");
  });

  it("no repite el sufijo si el título ya termina en «(copia)»", () => {
    expect(copyEventTitle("Boda (copia)")).toBe("Boda (copia)");
    expect(copyEventTitle("Boda (copia)   ")).toBe("Boda (copia)");
  });

  it("maneja espacios finales y títulos vacíos", () => {
    expect(copyEventTitle("Boda   ")).toBe("Boda (copia)");
    expect(copyEventTitle("   ")).toBe("");
    expect(copyEventTitle("")).toBe("");
  });

  it("respeta el largo máximo de 200 caracteres", () => {
    const long = "x".repeat(250);
    const copy = copyEventTitle(long);
    expect(copy.length).toBeLessThanOrEqual(200);
    expect(copy.endsWith(" (copia)")).toBe(true);
    expect(copy.startsWith("x".repeat(192))).toBe(true);
  });

  it("una copia de una copia no acumula sufijos", () => {
    const once = copyEventTitle("Boda");
    expect(copyEventTitle(once)).toBe(once);
  });
});

describe("duplicateQuote", () => {
  it("conserva cliente, ítems, cantidades y precios", () => {
    const source = quoteSource();
    const copy = duplicateQuote(source);

    expect(copy.eventId).toBe(source.eventId);
    expect(copy.quoteDate).toBe(source.quoteDate);
    expect(copy.notes).toBe("Incluye servicio");
    expect(copy.foodCost).toBe(180000);
    expect(copy.validUntil).toBe(source.validUntil);
    expect(copy.items).toEqual([
      { description: "Almuerzo", quantity: 40, unitPrice: 12000 },
      { description: "Coffee", quantity: 40, unitPrice: 2500 },
    ]);
    expect(copy.total).toBe(40 * 12000 + 40 * 2500);
  });

  it("limpia abonos, enlace, versión heredada y fecha de cobro, y parte en borrador v1", () => {
    const source = quoteSource();
    const copy = duplicateQuote(source);

    expect(copy.status).toBe("borrador");
    expect(copy.payments).toEqual([]);
    expect(copy.depositAmount).toBe(0);
    expect(copy.publicToken).toBeNull();
    expect(copy.version).toBe(1);
    expect(copy.parentQuoteId).toBeNull();
    expect(copy.dueDate).toBeNull();
    expect(copy.quoteNumber).toBeNull();
    expect(copy.lastContactedAt).toBeNull();
    expect(copy).not.toHaveProperty("id");
    expect(copy.items).not.toBe(source.items);
    expect(copy.items[0]).not.toBe(source.items[0]);
  });

  it("puede colgar la copia de otro evento sin perder los ítems", () => {
    const source = quoteSource();
    const copy = duplicateQuote(source, 99);

    expect(copy.eventId).toBe(99);
    expect(copy.items).toEqual(source.items);
    expect(copy.version).toBe(1);
    expect(copy.publicToken).toBeNull();
    expect(copy.payments).toEqual([]);
  });

  it("no modifica la cotización de origen al editar la copia", () => {
    const source = quoteSource();
    const copy = duplicateQuote(source);
    copy.items[0].unitPrice = 1;

    expect(source.items[0].unitPrice).toBe(12000);
    expect(source.payments).toHaveLength(1);
    expect(source.publicToken).toBe("enlace-origen");
    expect(source.version).toBe(3);
    expect(source.depositAmount).toBe(200000);
  });
});

describe("aviso de copia", () => {
  it("usa el texto Copia creada", () => {
    expect(COPY_CREATED_NOTICE).toBe("Copia creada");
  });
});
