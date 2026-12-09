/** Datos de prueba. No son registros reales. */
import { describe, expect, it } from "vitest";
import { buildCloudMigrationPlan } from "./cloudMigration";

function baseCollections() {
  return {
    suppliers: [{ id: 5, name: "Vega", phone: "+56911112222" }],
    ingredients: [
      { id: 10, name: "Tomate", unit: "kg", supplierId: 5, unitPrice: 1500, stockQty: 4, minStock: 2 },
    ],
    ingredientPrices: [{ id: 1, ingredientId: 10, unitPrice: 1500, recordedAt: "2026-11-01T00:00:00.000Z" }],
    recipes: [
      {
        id: 20,
        name: "Ensalada",
        yieldPortions: 10,
        suitableServices: ["almuerzo"],
        allergenTags: [],
        ingredients: [{ ingredientId: 10, quantity: 2 }],
      },
    ],
    clients: [{ id: 30, name: "María", phone: "+56933334444" }],
    events: [
      {
        id: 40,
        clientId: 30,
        title: "Almuerzo",
        eventDate: "2026-12-20T13:00:00.000Z",
        attendees: 20,
        status: "confirmado",
        services: ["almuerzo"],
        recipes: [{ recipeId: 20, serviceType: "almuerzo", portions: 20 }],
      },
    ],
    quotes: [
      {
        id: 50,
        eventId: 40,
        quoteNumber: "C-1",
        quoteDate: "2026-12-01T10:00:00.000Z",
        items: [{ description: "Menú", quantity: 20, unitPrice: 10000 }],
        status: "aceptada",
        version: 1,
        payments: [{ amount: 50000, paidAt: "2026-12-02T10:00:00.000Z", method: "transferencia" }],
      },
    ],
    shoppingLists: [
      {
        id: 60,
        eventId: 40,
        status: "pendiente",
        generatedAt: "2026-12-03T10:00:00.000Z",
        items: [{ ingredientId: 10, quantity: 4, unit: "kg", purchased: false }],
      },
    ],
    purchaseOrders: [
      {
        id: 70,
        supplierId: 5,
        eventId: 40,
        status: "enviada",
        orderedAt: "2026-12-04T10:00:00.000Z",
        items: [{ ingredientId: 10, quantity: 4, unit: "kg", unitPrice: 1500, receivedQty: 0 }],
      },
    ],
    stockMovements: [
      {
        id: 80,
        ingredientId: 10,
        qty: 4,
        kind: "entrada",
        eventId: 40,
        purchaseOrderId: 70,
        createdAt: "2026-12-01T00:00:00.000Z",
      },
    ],
    companySettings: { companyName: "Banquetes Sur", addIva: true, ivaRate: 19 },
  };
}

describe("buildCloudMigrationPlan", () => {
  it("construye el plan completo preservando relaciones y configurando empresa", () => {
    const res = buildCloudMigrationPlan(baseCollections());
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.plan.suppliers[0].oldId).toBe(5);
    expect(res.plan.ingredients[0].oldSupplierId).toBe(5);
    expect(res.plan.recipes[0].ingredients[0]).toEqual({ oldIngredientId: 10, quantity: 2 });
    expect(res.plan.events[0].oldClientId).toBe(30);
    expect(res.plan.quotes[0].total).toBe(200000);
    expect(res.plan.quotes[0].depositAmount).toBe(50000);
    expect(res.plan.companySettings?.companyName).toBe("Banquetes Sur");
  });

  it("rechaza eventos duplicados sin fecha antes de tocar la nube", () => {
    const data = baseCollections();
    data.events[0].eventDate = "";
    const res = buildCloudMigrationPlan(data);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toContain("Almuerzo");
    expect(res.error).toContain("fecha");
  });

  it("rechaza referencias rotas de cliente o receta", () => {
    const data = baseCollections();
    data.events[0].clientId = 999;
    const res = buildCloudMigrationPlan(data);
    expect(res.ok).toBe(false);
    if (res.ok) return;
    expect(res.error).toContain("cliente inexistente");
  });
});
