/** Datos de prueba. No son registros reales. */
import { describe, expect, it } from "vitest";
import {
  buildDaySheet,
  canViewDaySheet,
  DAY_SHEET_EMPTY,
  formatDaySheetDate,
  type DaySheetSource,
} from "./daySheet";
import type { DietaryTag } from "./ops";

function source(overrides: Partial<DaySheetSource> = {}): DaySheetSource {
  return {
    title: "TEST Almuerzo",
    eventDate: "2026-12-02T18:30:00",
    location: "TEST Salón Norte, Av. Ejemplo 120",
    attendees: 10,
    dietaryRestrictions: "TEST 2 sin gluten",
    dietaryTags: ["gluten", "vegano"],
    setupTime: "16:00",
    serviceTime: "19:00",
    endTime: "22:00",
    venueContact: "TEST Nora",
    venuePhone: "+56 9 0000 0000",
    notes: "TEST Entrar por el estacionamiento",
    clientName: "TEST Cliente",
    clientCompany: "TEST Empresa",
    clientPhone: "+56 9 1111 1111",
    clientEmail: "test@example.com",
    packingItems: [{ id: 1, label: "TEST Hielo", quantity: 2, packed: false }],
    staff: [{ id: 4, name: "TEST Ana", role: "cocina", notes: "TEST turno tarde" }],
    menu: [
      { recipeId: 1, serviceType: "cena", portions: 10, recipeName: "TEST Empanadas" },
      { recipeId: 2, serviceType: "desayuno", portions: 8, recipeName: "TEST Fruta" },
    ],
    recipes: [
      {
        id: 1,
        name: "TEST Empanadas",
        yieldPortions: 4,
        instructions: "TEST Hornear",
        allergenTags: ["gluten", "huevo"],
        ingredients: [
          { name: "Harina", unit: "g", quantity: 200 },
          { name: "Mantequilla", unit: "kg", quantity: 0.2 },
          { name: "Azúcar", unit: "g", quantity: 800 },
        ],
      },
      {
        id: 2,
        name: "TEST Fruta",
        yieldPortions: 4,
        instructions: null,
        allergenTags: [],
        ingredients: [{ name: "Manzana", unit: "unidad", quantity: 2 }],
      },
    ],
    ...overrides,
  };
}

describe("formatDaySheetDate", () => {
  it("formatea la fecha del evento y deja vacío lo que no es fecha", () => {
    expect(formatDaySheetDate("2026-12-02T18:30:00")).toBe("02 dic 2026, 18:30");
    expect(formatDaySheetDate("2026-12-02T18:30")).toBe("02 dic 2026, 18:30");
    expect(formatDaySheetDate("")).toBe(DAY_SHEET_EMPTY);
    expect(formatDaySheetDate("   ")).toBe(DAY_SHEET_EMPTY);
    expect(formatDaySheetDate(null)).toBe(DAY_SHEET_EMPTY);
    expect(formatDaySheetDate("ayer")).toBe(DAY_SHEET_EMPTY);
  });
});

describe("buildDaySheet", () => {
  it("escala las porciones de cada receta sin mezclar platos ni precios", () => {
    const sheet = buildDaySheet(source());
    expect(sheet.services.map((service) => service.label)).toEqual(["Desayuno", "Cena"]);

    const fruta = sheet.services[0].dishes[0];
    expect(fruta.name).toBe("TEST Fruta");
    expect(fruta.portionsLabel).toBe("8");
    expect(fruta.lines).toEqual([{ name: "Manzana", quantity: 4, unit: "unidad" }]);
    expect(fruta.lines[0]).not.toHaveProperty("unitPrice");

    const empanadas = sheet.services[1].dishes[0];
    expect(empanadas.portionsLabel).toBe("10");
    expect(empanadas.lines).toEqual([
      { name: "Harina", quantity: 500, unit: "g" },
      { name: "Mantequilla", quantity: 500, unit: "g" },
      { name: "Azúcar", quantity: 2, unit: "kg" },
    ]);
    expect(empanadas.instructions).toBe("TEST Hornear");
    expect(fruta.instructions).toBe(DAY_SHEET_EMPTY);
  });

  it("junta el mismo ingrediente dentro de la receta y trata rendimiento 0 como 1", () => {
    const sheet = buildDaySheet(
      source({
        menu: [{ recipeId: 7, serviceType: "almuerzo", portions: 2, recipeName: "TEST Masa" }],
        recipes: [
          {
            id: 7,
            name: "TEST Masa",
            yieldPortions: 0,
            instructions: null,
            allergenTags: [],
            ingredients: [
              { name: "Harina", unit: "g", quantity: 100 },
              { name: "Harina", unit: "kg", quantity: 0.1 },
            ],
          },
        ],
      }),
    );
    expect(sheet.services[0].dishes[0].lines).toEqual([{ name: "Harina", quantity: 400, unit: "g" }]);
  });

  it("no inventa ingredientes si faltan porciones o la receta", () => {
    const sheet = buildDaySheet(
      source({
        menu: [
          { recipeId: 1, serviceType: "almuerzo", portions: 0, recipeName: "TEST Empanadas" },
          { recipeId: 99, serviceType: "almuerzo", portions: 6, recipeName: "TEST Perdida" },
        ],
        recipes: [
          {
            id: 1,
            name: "TEST Empanadas",
            yieldPortions: 4,
            instructions: null,
            allergenTags: [],
            ingredients: [{ name: "Harina", unit: "g", quantity: 200 }],
          },
        ],
      }),
    );
    const [sinPorciones, perdida] = sheet.services[0].dishes;
    expect(sinPorciones.portionsLabel).toBe(DAY_SHEET_EMPTY);
    expect(sinPorciones.lines).toEqual([]);
    expect(sinPorciones.missingRecipe).toBe(false);
    expect(perdida.name).toBe("TEST Perdida");
    expect(perdida.lines).toEqual([]);
    expect(perdida.conflicts).toEqual([]);
    expect(perdida.missingRecipe).toBe(true);
  });

  it("destaca las alergias que chocan con el menú y deja las que no aplican", () => {
    const sheet = buildDaySheet(
      source({
        dietaryTags: ["gluten", "vegetariano"] as DietaryTag[],
        dietaryRestrictions: "TEST mesa 4",
        menu: [
          { recipeId: 1, serviceType: "almuerzo", portions: 4, recipeName: "TEST Empanadas" },
          { recipeId: 3, serviceType: "almuerzo", portions: 4, recipeName: "TEST Ceviche" },
          { recipeId: 4, serviceType: "almuerzo", portions: 4, recipeName: "TEST Arroz" },
        ],
        recipes: [
          {
            id: 1,
            name: "TEST Empanadas",
            yieldPortions: 4,
            instructions: null,
            allergenTags: ["gluten", "huevo"],
            ingredients: [],
          },
          {
            id: 3,
            name: "TEST Ceviche",
            yieldPortions: 4,
            instructions: null,
            allergenTags: ["mariscos"],
            ingredients: [],
          },
          {
            id: 4,
            name: "TEST Arroz",
            yieldPortions: 4,
            instructions: null,
            allergenTags: ["soja"],
            ingredients: [],
          },
        ],
      }),
    );

    expect(sheet.hasDietaryAlert).toBe(true);
    expect(sheet.dietaryLabels).toEqual(["Sin gluten / celíaco", "Vegetariano"]);
    expect(sheet.dietaryNotes).toBe("TEST mesa 4");
    const [empanadas, ceviche, arroz] = sheet.services[0].dishes;
    expect(empanadas.conflicts).toEqual(["Sin gluten / celíaco"]);
    expect(ceviche.conflicts).toEqual(["Vegetariano"]);
    expect(arroz.conflicts).toEqual([]);
  });

  it("marca alerta vegana cuando la receta lleva huevo, lactosa o mariscos", () => {
    const sheet = buildDaySheet(
      source({
        dietaryTags: ["vegano"],
        dietaryRestrictions: null,
        menu: [{ recipeId: 1, serviceType: "cena", portions: 4, recipeName: "TEST Torta" }],
        recipes: [
          {
            id: 1,
            name: "TEST Torta",
            yieldPortions: 4,
            instructions: null,
            allergenTags: ["huevo", "lactosa"],
            ingredients: [],
          },
        ],
      }),
    );
    expect(sheet.services[0].dishes[0].conflicts).toEqual(["Vegano"]);
    expect(sheet.hasDietaryAlert).toBe(true);
    expect(sheet.dietaryNotes).toBe(DAY_SHEET_EMPTY);
  });

  it("deja en — los campos vacíos y no completa packing, personal ni menú", () => {
    const sheet = buildDaySheet(
      source({
        title: "   ",
        eventDate: "",
        location: null,
        attendees: null,
        dietaryRestrictions: "  ",
        dietaryTags: [],
        setupTime: null,
        serviceTime: "",
        endTime: "   ",
        venueContact: null,
        venuePhone: null,
        notes: null,
        clientName: null,
        clientCompany: "  ",
        clientPhone: null,
        clientEmail: DAY_SHEET_EMPTY,
        packingItems: [],
        staff: [{ id: 1, name: "TEST Luis", role: "montaje", notes: "  " }],
        menu: [],
        recipes: [],
      }),
    );

    expect(sheet.title).toBe(DAY_SHEET_EMPTY);
    expect(sheet.date).toBe(DAY_SHEET_EMPTY);
    expect(sheet.setupTime).toBe(DAY_SHEET_EMPTY);
    expect(sheet.serviceTime).toBe(DAY_SHEET_EMPTY);
    expect(sheet.endTime).toBe(DAY_SHEET_EMPTY);
    expect(sheet.place).toBe(DAY_SHEET_EMPTY);
    expect(sheet.venueContact).toBe(DAY_SHEET_EMPTY);
    expect(sheet.venuePhone).toBe(DAY_SHEET_EMPTY);
    expect(sheet.clientName).toBe(DAY_SHEET_EMPTY);
    expect(sheet.clientCompany).toBe(DAY_SHEET_EMPTY);
    expect(sheet.clientPhone).toBe(DAY_SHEET_EMPTY);
    expect(sheet.clientEmail).toBe(DAY_SHEET_EMPTY);
    expect(sheet.attendees).toBe(DAY_SHEET_EMPTY);
    expect(sheet.notes).toBe(DAY_SHEET_EMPTY);
    expect(sheet.dietaryLabels).toEqual([]);
    expect(sheet.dietaryNotes).toBe(DAY_SHEET_EMPTY);
    expect(sheet.hasDietaryAlert).toBe(false);
    expect(sheet.services).toEqual([]);
    expect(sheet.packing).toEqual([]);
    expect(sheet.staff).toEqual([{ id: 1, name: "TEST Luis", role: "Montaje", notes: DAY_SHEET_EMPTY }]);
    expect(sheet).not.toHaveProperty("estimatedCost");
    expect(sheet).not.toHaveProperty("expenses");
    expect(JSON.stringify(sheet)).not.toMatch(/precio|margen|total|unitPrice/i);
  });

  it("un asistente en cero o inválido queda vacío", () => {
    expect(buildDaySheet(source({ attendees: 0 })).attendees).toBe(DAY_SHEET_EMPTY);
    expect(buildDaySheet(source({ attendees: Number.NaN })).attendees).toBe(DAY_SHEET_EMPTY);
    expect(buildDaySheet(source({ attendees: 24 })).attendees).toBe("24");
  });
});

describe("canViewDaySheet", () => {
  it("cocina, ventas y administración pueden ver la hoja", () => {
    expect(canViewDaySheet("cocina")).toBe(true);
    expect(canViewDaySheet("ventas")).toBe(true);
    expect(canViewDaySheet("admin")).toBe(true);
  });
});
