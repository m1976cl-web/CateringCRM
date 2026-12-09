/** Datos de prueba. No son registros reales. */
import { beforeEach, describe, expect, it } from "vitest";
import { buildCloudMigrationPlan } from "../shared/cloudMigration";
import { buildFinancialReport } from "../shared/reports";
import { readBackupCollections, serializeBackup, validateBackup } from "./backup";
import { local } from "./localStore";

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

describe("flujo operativo completo (smoke)", () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, "localStorage", {
      value: new MemoryStorage(),
      configurable: true,
    });
  });

  it("recorre catálogo → evento → compras/orden → cotización pública → consumo de stock → migración", async () => {
    const supplier = await local.createSupplier({ name: "Carnes Sur" });
    const meat = await local.createIngredient({
      name: "Lomo liso",
      unit: "kg",
      supplierId: supplier.id,
      unitPrice: 12000,
      stockQty: 5,
      minStock: 2,
    });
    const recipe = await local.createRecipe({
      name: "Lomo al horno",
      yieldPortions: 10,
      suitableServices: ["almuerzo"],
      ingredients: [{ ingredientId: meat.id, quantity: 3 }],
    });
    const client = await local.createClient({ name: "Cliente Prueba" });

    // Evento para 20 personas => necesita 6 kg; bodega tiene 5 kg => lista pide 1 kg
    const event = await local.createEvent({
      clientId: client.id,
      title: "Almuerzo Anual",
      eventDate: "2026-12-15T13:00:00.000Z",
      attendees: 20,
      status: "borrador",
      expenses: [{ id: 1, description: "Flete", amount: 25000, category: "transporte" }],
      services: ["almuerzo"],
      recipes: [{ recipeId: recipe.id, serviceType: "almuerzo", portions: 20 }],
    });

    const shopping = await local.getShoppingList(event.id, true);
    expect(shopping.items).toHaveLength(1);
    expect(shopping.items[0]).toMatchObject({ quantity: 1, unit: "kg", purchased: false });

    const orders = await local.createPurchaseOrders(event.id);
    expect(orders).toHaveLength(1);
    const received = await local.receivePurchaseOrder(orders[0].id, {
      invoiceNumber: "F-100",
      invoiceTotal: 12000,
      items: [{ id: orders[0].items[0].id, receivedQty: 1 }],
    });
    expect(received.status).toBe("recibida");

    // Stock pasó de 5 kg a 6 kg tras recibir la orden
    const afterReceive = local.listIngredients().find((i) => i.id === meat.id);
    expect(afterReceive?.stockQty).toBe(6);

    const quote = await local.createQuote({
      eventId: event.id,
      quoteNumber: "C-100",
      quoteDate: "2026-12-08T10:00:00.000Z",
      items: [{ description: "Almuerzo", quantity: 20, unitPrice: 15000 }],
      status: "enviada",
      foodCost: 72000,
      payments: [{ amount: 100000, paidAt: "2026-12-08T12:00:00.000Z", method: "transferencia" }],
      validUntil: "2026-12-30",
    });
    expect(quote.publicToken).toBeTruthy();

    // Cliente acepta por enlace público -> evento pasa a confirmado
    const publicRes = local.respondPublicQuote(quote.publicToken as string, "accept");
    expect(publicRes.status).toBe("aceptada");
    expect(local.getEvent(event.id).status).toBe("confirmado");

    // Marcar evento realizado descuenta 6 kg una sola vez -> stock queda en 0
    const done = await local.updateEvent(event.id, {
      clientId: client.id,
      title: event.title,
      eventDate: event.eventDate,
      attendees: 20,
      status: "realizado",
      expenses: event.expenses,
      services: ["almuerzo"],
      recipes: [{ recipeId: recipe.id, serviceType: "almuerzo", portions: 20 }],
    });
    expect(done.stockConsumed).toBe(true);
    expect(local.listIngredients().find((i) => i.id === meat.id)?.stockQty).toBe(0);

    // Reporte financiero refleja el evento completo
    const report = buildFinancialReport({
      events: [done],
      quotes: local.listQuotes().map((q) => ({
        id: q.id,
        eventId: q.eventId,
        quoteNumber: q.quoteNumber,
        quoteDate: q.quoteDate,
        status: q.status,
        grandTotal: q.total,
        depositAmount: q.depositAmount,
        payments: q.payments,
      })),
      orders: local.listPurchaseOrders(),
      recipes: local.listRecipes(),
      ingredients: local.listIngredients(),
      startDate: "2026-12-01",
      endDate: "2026-12-31",
    });
    expect(report.summary).toMatchObject({
      eventsCount: 1,
      acceptedRevenue: 300000,
      paid: 100000,
      balance: 200000,
      actualFood: 12000,
      otherCosts: 25000,
      actualCost: 37000,
      margin: 263000,
    });

    // Exportar respaldo y validarlo para migración a la nube
    const json = serializeBackup(readBackupCollections(localStorage), "2026-12-09T12:00:00.000Z");
    const validated = validateBackup(json);
    expect(validated.ok).toBe(true);
    if (!validated.ok) return;
    const plan = buildCloudMigrationPlan(validated.backup.collections);
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.plan.events).toHaveLength(1);
    expect(plan.plan.quotes).toHaveLength(1);
    expect(plan.plan.purchaseOrders).toHaveLength(1);
  });
});
