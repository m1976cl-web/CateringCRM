import type { DietaryTag, EventExpense, EventStaff, PackingItem } from "./ops";
import {
  quoteTotal,
  type EventStatus,
  type QuoteItem,
  type QuoteStatus,
  type ServiceType,
} from "./types";

export const COPY_CREATED_NOTICE = "Copia creada";

export const COPY_TITLE_SUFFIX = " (copia)";

/** Límite del título de evento en la base (varchar 200). */
const EVENT_TITLE_MAX_LENGTH = 200;

/**
 * Título de la copia: agrega « (copia)» una sola vez, ignora espacios finales
 * y recorta el título para no superar el largo máximo.
 */
export function copyEventTitle(title: string): string {
  const base = String(title ?? "").replace(/\s+$/, "");
  if (!base) return base;
  if (base.endsWith(COPY_TITLE_SUFFIX.trimEnd())) return base;
  const room = EVENT_TITLE_MAX_LENGTH - COPY_TITLE_SUFFIX.length;
  const trimmed = base.length > room ? base.slice(0, room) : base;
  return `${trimmed}${COPY_TITLE_SUFFIX}`;
}

export type EventDuplicateRecipe = {
  recipeId: number;
  serviceType: ServiceType;
  portions: number;
};

/** Datos del evento que pueden copiarse. El id no forma parte de la copia. */
export type EventDuplicateSource = {
  clientId: number;
  title: string;
  eventDate: string;
  location: string | null;
  attendees: number;
  status: EventStatus;
  dietaryRestrictions: string | null;
  dietaryTags: DietaryTag[];
  setupTime: string | null;
  serviceTime: string | null;
  endTime: string | null;
  venueContact: string | null;
  venuePhone: string | null;
  packingItems: PackingItem[];
  expenses: EventExpense[];
  staff: EventStaff[];
  notes: string | null;
  estimatedCost: number | null;
  services: ServiceType[];
  recipes: EventDuplicateRecipe[];
};

export type EventDuplicateDraft = Omit<EventDuplicateSource, "eventDate" | "status"> & {
  eventDate: "";
  status: "borrador";
  stockConsumed: false;
};

export type QuoteDuplicateSource = {
  eventId: number;
  quoteNumber: string | null;
  quoteDate: string;
  items: QuoteItem[];
  notes: string | null;
  status: QuoteStatus;
  depositAmount: number;
  foodCost: number;
  payments: ReadonlyArray<unknown>;
  version: number;
  parentQuoteId: number | null;
  publicToken: string | null;
  dueDate: string | null;
  validUntil: string | null;
  lastContactedAt: string | null;
};

export type QuoteDuplicateDraft = {
  eventId: number;
  quoteNumber: null;
  quoteDate: string;
  items: QuoteItem[];
  total: number;
  notes: string | null;
  status: "borrador";
  depositAmount: 0;
  foodCost: number;
  payments: [];
  version: 1;
  parentQuoteId: null;
  publicToken: null;
  dueDate: null;
  validUntil: string | null;
  lastContactedAt: null;
};

function cloneItems(items: QuoteItem[]): QuoteItem[] {
  return items.map((item) => ({
    description: item.description,
    quantity: item.quantity,
    unitPrice: item.unitPrice,
  }));
}

/** Copia editable del evento: mismo cliente, menú y precios; fecha vacía y borrador. */
export function duplicateEvent(source: EventDuplicateSource): EventDuplicateDraft {
  return {
    clientId: source.clientId,
    title: copyEventTitle(source.title),
    eventDate: "",
    location: source.location,
    attendees: source.attendees,
    status: "borrador",
    dietaryRestrictions: source.dietaryRestrictions,
    dietaryTags: [...source.dietaryTags],
    setupTime: source.setupTime,
    serviceTime: source.serviceTime,
    endTime: source.endTime,
    venueContact: source.venueContact,
    venuePhone: source.venuePhone,
    packingItems: source.packingItems.map((item) => ({ ...item })),
    expenses: source.expenses.map((item) => ({ ...item })),
    staff: source.staff.map((item) => ({ ...item })),
    notes: source.notes,
    estimatedCost: source.estimatedCost,
    stockConsumed: false,
    services: [...source.services],
    recipes: source.recipes.map((row) => ({
      recipeId: row.recipeId,
      serviceType: row.serviceType,
      portions: row.portions,
    })),
  };
}

/**
 * Copia editable de la cotización.
 * Conserva cliente (evento), ítems, cantidades y precios.
 * Parte en versión 1, sin abonos, sin enlace público, sin número ni fecha de cobro heredados.
 */
export function duplicateQuote(
  source: QuoteDuplicateSource,
  eventId: number = source.eventId,
): QuoteDuplicateDraft {
  const items = cloneItems(source.items);
  return {
    eventId,
    quoteNumber: null,
    quoteDate: source.quoteDate,
    items,
    total: quoteTotal(items),
    notes: source.notes,
    status: "borrador",
    depositAmount: 0,
    foodCost: source.foodCost,
    payments: [],
    version: 1,
    parentQuoteId: null,
    publicToken: null,
    dueDate: null,
    validUntil: source.validUntil,
    lastContactedAt: null,
  };
}
