import type { ShoppingReadiness } from "./eventReadiness";
import { isOpenPurchaseStatus, isPurchaseOrderStatus, PURCHASE_ORDER_STATUS_LABELS } from "./procurement";
import { normalizeDeposit, quoteBalance, sumPayments } from "./quoteLifecycle";
import type { EventStatus, QuoteStatus } from "./types";

/** Días calendario desde hoy, inclusive, que entran en la portada. */
export const WEEK_AGENDA_DAYS = 7;

const COLLECTIBLE_QUOTE_STATUSES: ReadonlySet<QuoteStatus> = new Set(["enviada", "aceptada"]);
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

export type WeekAgendaEventInput = {
  id: number;
  title: string;
  eventDate: string | null | undefined;
  clientName: string;
  portions: number;
  status: EventStatus;
  shopping: ShoppingReadiness;
};

export type WeekAgendaOrderInput = {
  id: number;
  eventId: number | null;
  status: string;
  supplierName: string | null;
  eventTitle: string | null;
  itemCount: number;
};

export type WeekAgendaQuoteInput = {
  id: number;
  eventId: number;
  quoteNumber: string | null;
  clientName: string;
  eventTitle: string;
  status: QuoteStatus;
  /** Total cotizado, en pesos. */
  total: number;
  payments?: Array<{ amount: number }> | null;
  depositAmount?: number | null;
};

export type WeekAgendaEvent = {
  id: number;
  title: string;
  eventDate: string;
  clientName: string;
  portions: number;
  status: EventStatus;
};

export type WeekAgendaPurchase = {
  key: string;
  kind: "lista" | "orden";
  eventId: number;
  eventTitle: string;
  eventDate: string;
  clientName: string;
  orderId: number | null;
  supplierName: string | null;
  itemCount: number | null;
  statusLabel: string;
};

export type WeekAgendaBalance = {
  quoteId: number;
  eventId: number;
  quoteNumber: string | null;
  clientName: string;
  eventTitle: string;
  eventDate: string;
  status: QuoteStatus;
  quotedTotal: number;
  paid: number;
  balance: number;
};

export type WeekAgenda = {
  events: WeekAgendaEvent[];
  purchases: WeekAgendaPurchase[];
  balances: WeekAgendaBalance[];
};

/** Inicio del día local de `now` y el instante exclusivo en que cierran los 7 días. */
export function weekAgendaBounds(now: Date = new Date(), days = WEEK_AGENDA_DAYS): { start: Date; end: Date } {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
  const end = new Date(start);
  end.setDate(end.getDate() + days);
  return { start, end };
}

export function parseAgendaDate(value: string | null | undefined): Date | null {
  if (value == null) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const dateOnly = DATE_ONLY.exec(trimmed);
  if (dateOnly) {
    const year = Number(dateOnly[1]);
    const month = Number(dateOnly[2]);
    const day = Number(dateOnly[3]);
    const date = new Date(year, month - 1, day);
    if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
    return date;
  }
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return null;
  return date;
}

export function isInWeekAgenda(
  value: string | null | undefined,
  now: Date = new Date(),
  days = WEEK_AGENDA_DAYS,
): boolean {
  const date = parseAgendaDate(value);
  if (!date) return false;
  const { start, end } = weekAgendaBounds(now, days);
  return date >= start && date < end;
}

function portionsOf(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.round(value));
}

function abonosOf(quote: WeekAgendaQuoteInput): number {
  if (Array.isArray(quote.payments)) return sumPayments(quote.payments);
  return normalizeDeposit(quote.depositAmount);
}

function byInstant(date: string, id: number): number {
  return parseAgendaDate(date)?.getTime() ?? id;
}

/**
 * Eventos con fecha en los 7 días desde hoy, sus compras aún abiertas
 * y el saldo de cada cotización enviada o aceptada (total cotizado − abonos).
 * Una fecha vacía o inválida deja el evento fuera. El día que cumple 7 días
 * a las 00:00 ya no entra.
 */
export function buildWeekAgenda(input: {
  events: WeekAgendaEventInput[];
  orders: WeekAgendaOrderInput[];
  quotes: WeekAgendaQuoteInput[];
  includeBalances?: boolean;
  now?: Date;
}): WeekAgenda {
  const now = input.now ?? new Date();
  const events = input.events
    .filter((event) => isInWeekAgenda(event.eventDate, now))
    .map((event) => ({
      id: event.id,
      title: event.title,
      eventDate: event.eventDate?.trim() ?? "",
      clientName: event.clientName,
      portions: portionsOf(event.portions),
      status: event.status,
      shopping: event.shopping,
    }))
    .sort((a, b) => byInstant(a.eventDate, a.id) - byInstant(b.eventDate, b.id) || a.id - b.id);

  const byId = new Map(events.map((event) => [event.id, event]));

  const purchases: WeekAgendaPurchase[] = [];
  for (const event of events) {
    if (event.shopping === "pending" || event.shopping === "partial") {
      purchases.push({
        key: `lista:${event.id}`,
        kind: "lista",
        eventId: event.id,
        eventTitle: event.title,
        eventDate: event.eventDate,
        clientName: event.clientName,
        orderId: null,
        supplierName: null,
        itemCount: null,
        statusLabel: event.shopping === "partial" ? "Compra a medias" : "Lista sin marcar",
      });
    }
  }
  for (const order of input.orders) {
    if (order.eventId == null || !isOpenPurchaseStatus(order.status)) continue;
    const event = byId.get(order.eventId);
    if (!event) continue;
    purchases.push({
      key: `orden:${order.id}`,
      kind: "orden",
      eventId: event.id,
      eventTitle: order.eventTitle?.trim() || event.title,
      eventDate: event.eventDate,
      clientName: event.clientName,
      orderId: order.id,
      supplierName: order.supplierName,
      itemCount: Number.isFinite(order.itemCount) ? Math.max(0, Math.round(order.itemCount)) : 0,
      statusLabel: isPurchaseOrderStatus(order.status)
        ? PURCHASE_ORDER_STATUS_LABELS[order.status]
        : order.status,
    });
  }
  purchases.sort((a, b) => {
    const byDate = byInstant(a.eventDate, a.eventId) - byInstant(b.eventDate, b.eventId);
    if (byDate !== 0) return byDate;
    if (a.kind !== b.kind) return a.kind === "lista" ? -1 : 1;
    return (a.orderId ?? 0) - (b.orderId ?? 0);
  });

  const balances: WeekAgendaBalance[] = [];
  if (input.includeBalances !== false) {
    for (const quote of input.quotes) {
      if (!COLLECTIBLE_QUOTE_STATUSES.has(quote.status)) continue;
      const event = byId.get(quote.eventId);
      if (!event) continue;
      const paidRaw = abonosOf(quote);
      const quotedTotal = Math.max(0, Math.round(Number(quote.total) || 0));
      const { deposit, balance } = quoteBalance(quotedTotal, paidRaw);
      if (balance <= 0) continue;
      balances.push({
        quoteId: quote.id,
        eventId: event.id,
        quoteNumber: quote.quoteNumber,
        clientName: quote.clientName || event.clientName,
        eventTitle: quote.eventTitle || event.title,
        eventDate: event.eventDate,
        status: quote.status,
        quotedTotal,
        paid: deposit,
        balance,
      });
    }
    balances.sort(
      (a, b) => byInstant(a.eventDate, a.quoteId) - byInstant(b.eventDate, b.quoteId) || a.quoteId - b.quoteId,
    );
  }

  return {
    events: events.map((event) => ({
      id: event.id,
      title: event.title,
      eventDate: event.eventDate,
      clientName: event.clientName,
      portions: event.portions,
      status: event.status,
    })),
    purchases,
    balances,
  };
}
