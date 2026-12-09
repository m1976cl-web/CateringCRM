/** Datos de prueba. No son registros reales. */
import { describe, expect, it } from "vitest";
import {
  buildConsolidatedProduction,
  buildConsolidatedShopping,
  defaultConsolidatedRange,
  filterEventsForRange,
  type ConsolidatedEventInput,
  type ConsolidatedIngredientInput,
  type ConsolidatedRecipeInput,
} from "./consolidatedOps";

const RECIPES: ConsolidatedRecipeInput[] = [
  {
    id: 1,
    name: "Lomo saltado",
    yieldPortions: 10,
    instructions: "Saltear al wok a fuego alto.",
    allergenTags: ["gluten"],
    ingredients: [
      { ingredientId: 100, name: "Lomo liso", unit: "g", quantity: 1500 },
      { ingredientId: 101, name: "Cebolla morada", unit: "g", quantity: 600 },
    ],
  },
  {
    id: 2,
    name: "Quiche de verduras",
    yieldPortions: 10,
    instructions: "Hornear 35 minutos.",
    allergenTags: ["gluten", "lactosa"],
    ingredients: [
      { ingredientId: 101, name: "Cebolla morada", unit: "g", quantity: 400 },
      { ingredientId: 102, name: "Huevos", unit: "unidad", quantity: 12 },
    ],
  },
];

const INGREDIENTS: ConsolidatedIngredientInput[] = [
  { id: 100, name: "Lomo liso", unit: "g", supplierId: 1, supplierName: "Carnes Sur", unitPrice: 11, stockQty: 2000 },
  { id: 101, name: "Cebolla morada", unit: "g", supplierId: 2, supplierName: "Vega", unitPrice: 1.2, stockQty: 500 },
  { id: 102, name: "Huevos", unit: "unidad", supplierId: 2, supplierName: "Vega", unitPrice: 250, stockQty: 30 },
];

const EVENTS: ConsolidatedEventInput[] = [
  {
    id: 10,
    title: "Almuerzo Gerencia",
    eventDate: "2026-12-09T13:00:00.000Z",
    clientName: "Norte SA",
    attendees: 20,
    status: "confirmado",
    dietaryTags: ["gluten"],
    dietaryRestrictions: "1 celíaco en mesa 2",
    recipes: [
      { recipeId: 1, serviceType: "almuerzo", portions: 20 },
      { recipeId: 2, serviceType: "almuerzo", portions: 10 },
    ],
  },
  {
    id: 11,
    title: "Cena Directorio",
    eventDate: "2026-12-11T20:00:00.000Z",
    clientName: "Sur Ltda",
    attendees: 20,
    status: "cotizado",
    dietaryTags: [],
    dietaryRestrictions: null,
    recipes: [{ recipeId: 1, serviceType: "cena", portions: 20 }],
  },
  {
    id: 12,
    title: "Evento Cancelado",
    eventDate: "2026-12-10T12:00:00.000Z",
    clientName: "Otro",
    attendees: 30,
    status: "cancelado",
    recipes: [{ recipeId: 1, serviceType: "almuerzo", portions: 30 }],
  },
];

describe("defaultConsolidatedRange & filterEventsForRange", () => {
  it("calcula rango de 7 días desde hoy inclusive", () => {
    const range = defaultConsolidatedRange(new Date(2026, 11, 8, 22, 0, 0));
    expect(range).toEqual({ start: "2026-12-08", end: "2026-12-14" });
  });

  it("filtra por fechas y excluye cancelados/realizados por defecto", () => {
    const filtered = filterEventsForRange(EVENTS, {
      startDate: "2026-12-08",
      endDate: "2026-12-14",
    });
    expect(filtered.map((e) => e.id)).toEqual([10, 11]);
  });

  it("permite filtrar solo estados confirmados", () => {
    const filtered = filterEventsForRange(EVENTS, {
      startDate: "2026-12-08",
      endDate: "2026-12-14",
      statuses: ["confirmado"],
    });
    expect(filtered.map((e) => e.id)).toEqual([10]);
  });
});

describe("buildConsolidatedShopping", () => {
  it("suma ingredientes de múltiples eventos y descuenta bodega una sola vez", () => {
    const selected = EVENTS.slice(0, 2);
    const result = buildConsolidatedShopping({
      events: selected,
      recipes: RECIPES,
      ingredients: INGREDIENTS,
      subtractStock: true,
    });

    // Lomo: (20/10)*1.5kg + (20/10)*1.5kg = 6 kg; stock 2 kg => comprar 4 kg
    const lomo = result.items.find((i) => i.ingredientId === 100);
    expect(lomo).toMatchObject({
      totalNeed: 6,
      unit: "kg",
      stockQty: 2000,
      stockUnit: "g",
      coveredByStock: 2,
      toBuyQty: 4,
      estimatedCost: 44000,
    });
    expect(lomo?.events.map((e) => ({ id: e.eventId, qty: e.quantity }))).toEqual([
      { id: 10, qty: 3 },
      { id: 11, qty: 3 },
    ]);

    // Cebolla: (20/10)*0.6 + (10/10)*0.4 + (20/10)*0.6 = 1.2 + 0.4 + 1.2 = 2.8 kg; stock 0.5 kg => comprar 2.3 kg
    const cebolla = result.items.find((i) => i.ingredientId === 101);
    expect(cebolla).toMatchObject({
      totalNeed: 2.8,
      unit: "kg",
      toBuyQty: 2.3,
      estimatedCost: 2760,
    });

    // Huevos: 12 unidad; stock 30 unidad => cubierto totalmente (toBuyQty = 0), fuera de shareItems
    const huevos = result.items.find((i) => i.ingredientId === 102);
    expect(huevos).toMatchObject({
      totalNeed: 12,
      toBuyQty: 0,
      coveredByStock: 12,
      estimatedCost: 0,
    });
    expect(result.coveredCount).toBe(1);
    expect(result.shareItems.map((s) => s.name)).toEqual(["Lomo liso", "Cebolla morada"]);
    expect(result.netEstimate).toBe(46760);
  });

  it("permite calcular la compra bruta sin descontar bodega", () => {
    const result = buildConsolidatedShopping({
      events: EVENTS.slice(0, 2),
      recipes: RECIPES,
      ingredients: INGREDIENTS,
      subtractStock: false,
    });
    const huevos = result.items.find((i) => i.ingredientId === 102);
    expect(huevos?.toBuyQty).toBe(12);
    expect(result.shareItems).toHaveLength(3);
    expect(result.netEstimate).toBe(result.grossEstimate);
  });
});

describe("buildConsolidatedProduction", () => {
  it("agrupa recetas repetidas sumando porciones y agrega mise en place sin precios", () => {
    const result = buildConsolidatedProduction({
      events: EVENTS.slice(0, 2),
      recipes: RECIPES,
    });

    expect(result.totalPortions).toBe(50);
    expect(result.dietaryAlerts).toHaveLength(1);
    expect(result.dietaryAlerts[0]).toMatchObject({
      eventId: 10,
      dietaryLabels: ["Sin gluten / celíaco"],
      dietaryNotes: "1 celíaco en mesa 2",
    });

    const lomoDish = result.dishes.find((d) => d.recipeId === 1);
    expect(lomoDish).toMatchObject({
      name: "Lomo saltado",
      totalPortions: 40,
      instructions: "Saltear al wok a fuego alto.",
    });
    expect(lomoDish?.allocations).toHaveLength(2);
    expect(lomoDish?.allocations[0].conflicts).toEqual(["Sin gluten / celíaco"]);
    expect(lomoDish?.lines).toEqual([
      { name: "Lomo liso", quantity: 6, unit: "kg" },
      { name: "Cebolla morada", quantity: 2.4, unit: "kg" },
    ]);

    expect(result.totalIngredients).toEqual([
      { name: "Cebolla morada", quantity: 2.8, unit: "kg" },
      { name: "Huevos", quantity: 12, unit: "unidad" },
      { name: "Lomo liso", quantity: 6, unit: "kg" },
    ]);
  });
});
