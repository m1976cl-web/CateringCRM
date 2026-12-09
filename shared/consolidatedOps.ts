import { DIETARY_TAG_LABELS, parseDietaryTags, recipeConflicts, type DietaryTag } from "./ops";
import {
  buildShoppingLinesNormalized,
  convertQuantity,
  fromCanonical,
  quantityAfterStock,
  roundQty,
  scaleRecipeLines,
  toCanonical,
  type RecipeForShopping,
} from "./shopping";
import type { ShoppingShareItem } from "./shoppingShare";
import {
  SERVICE_TYPE_LABELS,
  type EventStatus,
  type IngredientUnit,
  type ServiceType,
} from "./types";
import { parseAgendaDate } from "./weekAgenda";

export const DEFAULT_CONSOLIDATED_STATUSES: readonly EventStatus[] = [
  "borrador",
  "cotizado",
  "confirmado",
];

export type ConsolidatedEventInput = {
  id: number;
  title: string;
  eventDate: string;
  clientName: string;
  attendees: number;
  status: EventStatus;
  dietaryTags?: DietaryTag[];
  dietaryRestrictions?: string | null;
  recipes: Array<{
    recipeId: number;
    serviceType: ServiceType;
    portions: number;
    recipeName?: string;
  }>;
};

export type ConsolidatedRecipeInput = {
  id: number;
  name: string;
  yieldPortions: number;
  instructions: string | null;
  allergenTags: DietaryTag[];
  ingredients: Array<{
    ingredientId: number;
    name: string;
    unit: IngredientUnit;
    quantity: number;
  }>;
};

export type ConsolidatedIngredientInput = {
  id: number;
  name: string;
  unit: IngredientUnit;
  supplierId: number | null;
  supplierName?: string | null;
  unitPrice: number | null;
  stockQty?: number | null;
};

export type ConsolidatedEventBreakdown = {
  eventId: number;
  eventTitle: string;
  eventDate: string;
  quantity: number;
  unit: IngredientUnit;
};

export type ConsolidatedShoppingItem = {
  ingredientId: number;
  name: string;
  unit: IngredientUnit;
  totalNeed: number;
  stockQty: number;
  stockUnit: IngredientUnit;
  coveredByStock: number;
  toBuyQty: number;
  supplierId: number | null;
  supplierName: string | null;
  unitPrice: number | null;
  estimatedCost: number | null;
  events: ConsolidatedEventBreakdown[];
};

export type ConsolidatedShoppingResult = {
  items: ConsolidatedShoppingItem[];
  shareItems: ShoppingShareItem[];
  grossEstimate: number;
  netEstimate: number;
  coveredCount: number;
};

export type ConsolidatedProductionAllocation = {
  eventId: number;
  eventTitle: string;
  eventDate: string;
  serviceType: ServiceType;
  serviceLabel: string;
  portions: number;
  conflicts: string[];
};

export type ConsolidatedProductionDish = {
  recipeId: number;
  name: string;
  totalPortions: number;
  lines: Array<{ name: string; quantity: number; unit: IngredientUnit }>;
  instructions: string;
  allergenLabels: string[];
  allocations: ConsolidatedProductionAllocation[];
  missingRecipe: boolean;
};

export type ConsolidatedProductionAlert = {
  eventId: number;
  eventTitle: string;
  eventDate: string;
  attendees: number;
  dietaryLabels: string[];
  dietaryNotes: string;
};

export type ConsolidatedProductionResult = {
  dishes: ConsolidatedProductionDish[];
  totalIngredients: Array<{ name: string; quantity: number; unit: IngredientUnit }>;
  dietaryAlerts: ConsolidatedProductionAlert[];
  totalPortions: number;
};

function toLocalYmd(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function defaultConsolidatedRange(now: Date = new Date()): { start: string; end: string } {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + 6);
  return { start: toLocalYmd(start), end: toLocalYmd(end) };
}

export function filterEventsForRange<
  T extends { id: number; eventDate: string | null | undefined; status: EventStatus },
>(
  events: readonly T[],
  opts: {
    startDate: string;
    endDate: string;
    statuses?: ReadonlySet<EventStatus> | readonly EventStatus[];
  },
): T[] {
  const start = parseAgendaDate(opts.startDate);
  const endDay = parseAgendaDate(opts.endDate);
  if (!start || !endDay) return [];
  const startMs = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 0, 0, 0, 0).getTime();
  const endExcl = new Date(endDay.getFullYear(), endDay.getMonth(), endDay.getDate() + 1, 0, 0, 0, 0).getTime();
  if (endExcl <= startMs) return [];

  const allowed: ReadonlySet<EventStatus> = opts.statuses
    ? opts.statuses instanceof Set
      ? opts.statuses
      : new Set(opts.statuses)
    : new Set(DEFAULT_CONSOLIDATED_STATUSES);

  return events
    .filter((event) => {
      if (!allowed.has(event.status)) return false;
      const d = parseAgendaDate(event.eventDate);
      if (!d) return false;
      const ms = d.getTime();
      return ms >= startMs && ms < endExcl;
    })
    .sort((a, b) => {
      const ta = parseAgendaDate(a.eventDate)?.getTime() ?? 0;
      const tb = parseAgendaDate(b.eventDate)?.getTime() ?? 0;
      return ta - tb || a.id - b.id;
    });
}

function toRecipesForShopping(
  eventRecipes: ConsolidatedEventInput["recipes"],
  recipesById: Map<number, ConsolidatedRecipeInput>,
  ingredientsById: Map<number, ConsolidatedIngredientInput>,
): RecipeForShopping[] {
  return eventRecipes.map((row) => {
    const recipe = recipesById.get(row.recipeId);
    return {
      yieldPortions: recipe?.yieldPortions ?? 1,
      portions: row.portions,
      ingredients: (recipe?.ingredients ?? []).map((ing) => {
        const cat = ingredientsById.get(ing.ingredientId);
        return {
          ingredientId: ing.ingredientId,
          name: cat?.name ?? ing.name,
          unit: cat?.unit ?? ing.unit,
          quantity: ing.quantity,
          supplierId: cat?.supplierId ?? null,
          supplierName: cat?.supplierName ?? null,
          unitPrice: cat?.unitPrice ?? null,
        };
      }),
    };
  });
}

/**
 * Consolida los insumos necesarios para múltiples eventos, normaliza unidades,
 * descuenta el stock actual de bodega una sola vez y genera ítems listos para compartir.
 */
export function buildConsolidatedShopping(input: {
  events: readonly ConsolidatedEventInput[];
  recipes: readonly ConsolidatedRecipeInput[];
  ingredients: readonly ConsolidatedIngredientInput[];
  subtractStock?: boolean;
}): ConsolidatedShoppingResult {
  const subtractStock = input.subtractStock !== false;
  const recipesById = new Map(input.recipes.map((r) => [r.id, r]));
  const ingredientsById = new Map(input.ingredients.map((i) => [i.id, i]));

  const sortedEvents = [...input.events].sort(
    (a, b) =>
      (parseAgendaDate(a.eventDate)?.getTime() ?? 0) -
        (parseAgendaDate(b.eventDate)?.getTime() ?? 0) || a.id - b.id,
  );

  const allRecipeRows = sortedEvents.flatMap((event) =>
    toRecipesForShopping(event.recipes, recipesById, ingredientsById),
  );
  const mergedLines = buildShoppingLinesNormalized(allRecipeRows);

  const perEventLines = sortedEvents.map((event) => ({
    event,
    lines: buildShoppingLinesNormalized(
      toRecipesForShopping(event.recipes, recipesById, ingredientsById),
    ),
  }));

  const items: ConsolidatedShoppingItem[] = mergedLines.map((line) => {
    const cat = ingredientsById.get(line.ingredientId);
    const stockUnit = cat?.unit ?? line.unit;
    const stockQty = roundQty(Math.max(0, cat?.stockQty ?? 0));
    const totalNeed = roundQty(line.quantity);
    const toBuyQty = subtractStock
      ? quantityAfterStock(totalNeed, line.unit, stockQty, stockUnit)
      : totalNeed;
    const coveredByStock = roundQty(Math.max(0, totalNeed - toBuyQty));
    const estimatedCost =
      line.unitPrice != null ? roundQty(toBuyQty * line.unitPrice) : null;

    const events: ConsolidatedEventBreakdown[] = [];
    for (const entry of perEventLines) {
      let sum = 0;
      for (const evLine of entry.lines) {
        if (evLine.ingredientId !== line.ingredientId) continue;
        const converted = convertQuantity(evLine.quantity, evLine.unit, line.unit);
        if (converted != null) sum += converted;
      }
      if (sum > 0) {
        events.push({
          eventId: entry.event.id,
          eventTitle: entry.event.title,
          eventDate: entry.event.eventDate,
          quantity: roundQty(sum),
          unit: line.unit,
        });
      }
    }

    return {
      ingredientId: line.ingredientId,
      name: line.name,
      unit: line.unit,
      totalNeed,
      stockQty,
      stockUnit,
      coveredByStock,
      toBuyQty,
      supplierId: line.supplierId,
      supplierName: line.supplierName,
      unitPrice: line.unitPrice,
      estimatedCost,
      events,
    };
  });

  const shareItems: ShoppingShareItem[] = items
    .filter((item) => item.toBuyQty > 0)
    .map((item) => ({
      name: item.name,
      quantity: item.toBuyQty,
      unit: item.unit,
      supplierId: item.supplierId,
      supplierName: item.supplierName,
      unitPrice: item.unitPrice,
      purchased: false,
    }));

  const grossEstimate = roundQty(
    items.reduce(
      (sum, item) => sum + (item.unitPrice != null ? item.totalNeed * item.unitPrice : 0),
      0,
    ),
  );
  const netEstimate = roundQty(
    items.reduce((sum, item) => sum + (item.estimatedCost ?? 0), 0),
  );
  const coveredCount = items.filter((item) => item.toBuyQty <= 0).length;

  return { items, shareItems, grossEstimate, netEstimate, coveredCount };
}

/**
 * Consolida la producción de cocina (mise en place por receta e ingredientes totales)
 * para un conjunto de eventos seleccionados. Nunca incluye precios ni márgenes.
 */
export function buildConsolidatedProduction(input: {
  events: readonly ConsolidatedEventInput[];
  recipes: readonly ConsolidatedRecipeInput[];
}): ConsolidatedProductionResult {
  const recipesById = new Map(input.recipes.map((r) => [r.id, r]));
  const sortedEvents = [...input.events].sort(
    (a, b) =>
      (parseAgendaDate(a.eventDate)?.getTime() ?? 0) -
        (parseAgendaDate(b.eventDate)?.getTime() ?? 0) || a.id - b.id,
  );

  const grouped = new Map<
    number,
    {
      recipeId: number;
      fallbackName: string;
      totalPortions: number;
      allocations: ConsolidatedProductionAllocation[];
    }
  >();

  const dietaryAlerts: ConsolidatedProductionAlert[] = [];
  let totalPortions = 0;

  for (const event of sortedEvents) {
    const eventTags = parseDietaryTags(event.dietaryTags ?? []);
    const dietaryNotes = event.dietaryRestrictions?.trim() ?? "";
    if (eventTags.length > 0 || dietaryNotes) {
      dietaryAlerts.push({
        eventId: event.id,
        eventTitle: event.title,
        eventDate: event.eventDate,
        attendees: event.attendees,
        dietaryLabels: eventTags.map((tag) => DIETARY_TAG_LABELS[tag]),
        dietaryNotes,
      });
    }

    for (const row of event.recipes) {
      const portions = Number.isFinite(row.portions) && row.portions > 0 ? Math.round(row.portions) : 0;
      if (portions <= 0) continue;
      totalPortions += portions;
      const recipe = recipesById.get(row.recipeId);
      const conflicts = recipe
        ? recipeConflicts(recipe.allergenTags, eventTags).map((tag) => DIETARY_TAG_LABELS[tag])
        : [];
      const allocation: ConsolidatedProductionAllocation = {
        eventId: event.id,
        eventTitle: event.title,
        eventDate: event.eventDate,
        serviceType: row.serviceType,
        serviceLabel: SERVICE_TYPE_LABELS[row.serviceType] ?? row.serviceType,
        portions,
        conflicts,
      };
      const existing = grouped.get(row.recipeId);
      if (existing) {
        existing.totalPortions += portions;
        existing.allocations.push(allocation);
      } else {
        grouped.set(row.recipeId, {
          recipeId: row.recipeId,
          fallbackName: row.recipeName?.trim() || `Receta #${row.recipeId}`,
          totalPortions: portions,
          allocations: [allocation],
        });
      }
    }
  }

  const totalIngredientMap = new Map<string, { name: string; quantity: number; unit: IngredientUnit }>();

  const dishes: ConsolidatedProductionDish[] = [...grouped.values()]
    .map((entry) => {
      const recipe = recipesById.get(entry.recipeId);
      const lines = recipe
        ? scaleRecipeLines(recipe.yieldPortions, entry.totalPortions, recipe.ingredients)
        : [];
      for (const line of lines) {
        const canon = toCanonical(line.quantity, line.unit);
        const key = `${line.name}:${canon.unit}`;
        const acc = totalIngredientMap.get(key);
        if (acc) acc.quantity += canon.quantity;
        else totalIngredientMap.set(key, { name: line.name, quantity: canon.quantity, unit: canon.unit });
      }
      return {
        recipeId: entry.recipeId,
        name: recipe?.name?.trim() || entry.fallbackName,
        totalPortions: entry.totalPortions,
        lines,
        instructions: recipe?.instructions?.trim() ?? "",
        allergenLabels: recipe ? recipe.allergenTags.map((tag) => DIETARY_TAG_LABELS[tag]) : [],
        allocations: entry.allocations,
        missingRecipe: !recipe,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "es"));

  const totalIngredients = [...totalIngredientMap.values()]
    .map((entry) => {
      const pretty = fromCanonical(entry.quantity, entry.unit);
      return { name: entry.name, quantity: pretty.quantity, unit: pretty.unit };
    })
    .sort((a, b) => a.name.localeCompare(b.name, "es"));

  return {
    dishes,
    totalIngredients,
    dietaryAlerts,
    totalPortions,
  };
}
