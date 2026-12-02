import {
  DIETARY_TAG_LABELS,
  recipeConflicts,
  STAFF_ROLE_LABELS,
  type DietaryTag,
  type EventStaff,
  type PackingItem,
} from "./ops";
import { TEAM_ROLES, type TeamRole } from "./roles";
import { scaleRecipeLines } from "./shopping";
import {
  SERVICE_TYPE_LABELS,
  SERVICE_TYPES,
  type IngredientUnit,
  type ServiceType,
} from "./types";

export const DAY_SHEET_EMPTY = "—";

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

export type DaySheetRecipe = {
  id: number;
  name: string;
  yieldPortions: number;
  instructions: string | null;
  allergenTags: DietaryTag[];
  ingredients: Array<{ name: string; unit: IngredientUnit; quantity: number }>;
};

export type DaySheetMenuRow = {
  recipeId: number;
  serviceType: ServiceType;
  portions: number;
  recipeName: string;
};

/** Solo datos operativos. Precios, márgenes y cobros no entran. */
export type DaySheetSource = {
  title: string;
  eventDate: string;
  location: string | null;
  attendees: number | null;
  dietaryRestrictions: string | null;
  dietaryTags: DietaryTag[];
  setupTime: string | null;
  serviceTime: string | null;
  endTime: string | null;
  venueContact: string | null;
  venuePhone: string | null;
  notes: string | null;
  clientName: string | null;
  clientCompany: string | null;
  clientPhone: string | null;
  clientEmail: string | null;
  packingItems: PackingItem[];
  staff: EventStaff[];
  menu: DaySheetMenuRow[];
  recipes: DaySheetRecipe[];
};

export type DaySheetLine = {
  name: string;
  quantity: number;
  unit: IngredientUnit;
};

export type DaySheetDish = {
  name: string;
  portionsLabel: string;
  lines: DaySheetLine[];
  instructions: string;
  conflicts: string[];
  missingRecipe: boolean;
};

export type DaySheetService = {
  serviceType: ServiceType;
  label: string;
  dishes: DaySheetDish[];
};

export type DaySheet = {
  title: string;
  date: string;
  setupTime: string;
  serviceTime: string;
  endTime: string;
  place: string;
  venueContact: string;
  venuePhone: string;
  clientName: string;
  clientCompany: string;
  clientPhone: string;
  clientEmail: string;
  attendees: string;
  dietaryLabels: string[];
  dietaryNotes: string;
  hasDietaryAlert: boolean;
  services: DaySheetService[];
  packing: Array<{ id: number; label: string; quantity: number; packed: boolean }>;
  staff: Array<{ id: number; name: string; role: string; notes: string }>;
  notes: string;
};

export function canViewDaySheet(role: TeamRole): boolean {
  return (TEAM_ROLES as readonly string[]).includes(role);
}

export function formatDaySheetDate(value: string | null | undefined): string {
  const raw = value?.trim() ?? "";
  if (!raw) return DAY_SHEET_EMPTY;
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return DAY_SHEET_EMPTY;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getDate())} ${MONTHS[date.getMonth()]} ${date.getFullYear()}, ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function textOrEmpty(value: string | null | undefined): string {
  const trimmed = value?.trim() ?? "";
  if (!trimmed || trimmed === DAY_SHEET_EMPTY) return DAY_SHEET_EMPTY;
  return trimmed;
}

function attendeesLabel(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value) || value <= 0) return DAY_SHEET_EMPTY;
  return String(value);
}

function dishName(recipe: DaySheetRecipe | undefined, recipeName: string): string {
  const fromCatalog = recipe?.name?.trim() ?? "";
  if (fromCatalog && fromCatalog !== DAY_SHEET_EMPTY) return fromCatalog;
  return textOrEmpty(recipeName);
}

export function buildDaySheet(source: DaySheetSource): DaySheet {
  const recipeById = new Map(source.recipes.map((recipe) => [recipe.id, recipe]));
  const dietaryLabels = source.dietaryTags.map((tag) => DIETARY_TAG_LABELS[tag]);
  const dietaryNotes = textOrEmpty(source.dietaryRestrictions);
  const usedServices = new Set(source.menu.map((row) => row.serviceType));

  const services: DaySheetService[] = SERVICE_TYPES.filter((serviceType) =>
    usedServices.has(serviceType),
  ).map((serviceType) => ({
    serviceType,
    label: SERVICE_TYPE_LABELS[serviceType],
    dishes: source.menu
      .filter((row) => row.serviceType === serviceType)
      .map((row) => {
        const recipe = recipeById.get(row.recipeId);
        const portions =
          Number.isFinite(row.portions) && row.portions > 0 ? row.portions : null;
        const lines =
          recipe && portions != null
            ? scaleRecipeLines(recipe.yieldPortions, portions, recipe.ingredients)
            : [];
        return {
          name: dishName(recipe, row.recipeName),
          portionsLabel: portions != null ? String(portions) : DAY_SHEET_EMPTY,
          lines,
          instructions: textOrEmpty(recipe?.instructions),
          conflicts: recipe
            ? recipeConflicts(recipe.allergenTags, source.dietaryTags).map(
                (tag) => DIETARY_TAG_LABELS[tag],
              )
            : [],
          missingRecipe: !recipe,
        };
      }),
  }));

  return {
    title: textOrEmpty(source.title),
    date: formatDaySheetDate(source.eventDate),
    setupTime: textOrEmpty(source.setupTime),
    serviceTime: textOrEmpty(source.serviceTime),
    endTime: textOrEmpty(source.endTime),
    place: textOrEmpty(source.location),
    venueContact: textOrEmpty(source.venueContact),
    venuePhone: textOrEmpty(source.venuePhone),
    clientName: textOrEmpty(source.clientName),
    clientCompany: textOrEmpty(source.clientCompany),
    clientPhone: textOrEmpty(source.clientPhone),
    clientEmail: textOrEmpty(source.clientEmail),
    attendees: attendeesLabel(source.attendees),
    dietaryLabels,
    dietaryNotes,
    hasDietaryAlert: dietaryLabels.length > 0 || dietaryNotes !== DAY_SHEET_EMPTY,
    services,
    packing: source.packingItems.map((item) => ({
      id: item.id,
      label: item.label,
      quantity: item.quantity,
      packed: item.packed,
    })),
    staff: source.staff.map((person) => ({
      id: person.id,
      name: person.name,
      role: STAFF_ROLE_LABELS[person.role],
      notes: textOrEmpty(person.notes),
    })),
    notes: textOrEmpty(source.notes),
  };
}
