import { buildEventOperatingResult } from "./procurement";
import { aggregateClientMoney, normalizeDeposit } from "./quoteLifecycle";
import { estimateFoodCost, roundQty } from "./shopping";
import type { EventStatus, IngredientUnit, QuoteStatus } from "./types";
import { parseAgendaDate } from "./weekAgenda";

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

export type ReportEventInput = {
  id: number;
  clientId: number;
  clientName: string;
  title: string;
  eventDate: string;
  status: EventStatus;
  attendees: number;
  estimatedCost: number | null;
  expenses: Array<{ amount: number }>;
  recipes: Array<{ recipeId: number; portions: number; recipeName?: string }>;
};

export type ReportQuoteInput = {
  id: number;
  eventId: number;
  quoteNumber: string | null;
  quoteDate: string;
  status: QuoteStatus;
  /** Total oficial de la cotización (con IVA si aplica). */
  grandTotal: number;
  depositAmount?: number | null;
  payments?: Array<{ amount: number; paidAt: string }> | null;
};

export type ReportOrderInput = {
  id: number;
  eventId: number | null;
  status: string;
  invoiceTotal?: number | null;
  orderedAt?: string;
  receivedAt?: string | null;
  items: Array<{ receivedQty: number; unitPrice: number }>;
};

export type ReportRecipeInput = {
  id: number;
  name: string;
  yieldPortions: number;
  ingredients: Array<{ ingredientId: number; name: string; unit: IngredientUnit; quantity: number }>;
};

export type ReportIngredientInput = {
  id: number;
  name: string;
  unit: IngredientUnit;
  supplierId: number | null;
  supplierName?: string | null;
  unitPrice: number | null;
  priceHistory?: Array<{ id: number; unitPrice: number; recordedAt: string }>;
};

export type ReportEventRow = {
  eventId: number;
  title: string;
  eventDate: string;
  clientId: number;
  clientName: string;
  status: EventStatus;
  attendees: number;
  acceptedRevenue: number;
  revenue: number;
  revenueSource: "aceptada" | "estimada" | "ninguna";
  paid: number;
  balance: number;
  estimatedFood: number;
  actualFood: number;
  otherCosts: number;
  actualCost: number;
  margin: number | null;
  marginPct: number | null;
  invoiced: number;
  openOrders: number;
};

export type ReportMonthlyRow = {
  monthKey: string;
  monthLabel: string;
  eventsCount: number;
  acceptedRevenue: number;
  collected: number;
  purchasesCost: number;
  otherExpenses: number;
  margin: number;
};

export type ReportClientRow = {
  clientId: number;
  clientName: string;
  eventsCount: number;
  acceptedRevenue: number;
  paid: number;
  balance: number;
  actualCost: number;
  margin: number;
};

export type ReportRecipeRank = {
  recipeId: number;
  name: string;
  eventsCount: number;
  totalPortions: number;
};

export type ReportPriceChange = {
  ingredientId: number;
  name: string;
  unit: IngredientUnit;
  supplierName: string | null;
  previousPrice: number;
  currentPrice: number;
  delta: number;
  deltaPct: number;
  recordedAt: string;
};

export type ReportQuotesSummary = {
  totalCount: number;
  decidedOrSentCount: number;
  acceptedCount: number;
  rejectedCount: number;
  pendingCount: number;
  conversionRatePct: number | null;
  quotedAmount: number;
};

export type FinancialReport = {
  summary: {
    eventsCount: number;
    acceptedRevenue: number;
    projectedRevenue: number;
    paid: number;
    balance: number;
    estimatedFood: number;
    actualFood: number;
    otherCosts: number;
    actualCost: number;
    margin: number;
    marginPct: number | null;
    invoiced: number;
  };
  quotes: ReportQuotesSummary;
  events: ReportEventRow[];
  monthly: ReportMonthlyRow[];
  topClients: ReportClientRow[];
  topRecipes: ReportRecipeRank[];
  priceChanges: ReportPriceChange[];
};

function toYmd(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function defaultReportRange(now: Date = new Date()): { start: string; end: string } {
  const start = new Date(now.getFullYear(), now.getMonth(), 1, 0, 0, 0, 0);
  const end = new Date(now.getFullYear(), now.getMonth() + 1, 0, 0, 0, 0);
  return { start: toYmd(start), end: toYmd(end) };
}

export function presetReportRange(
  preset: "this_month" | "prev_month" | "last_90" | "this_year",
  now: Date = new Date(),
): { start: string; end: string } {
  if (preset === "this_month") return defaultReportRange(now);
  if (preset === "prev_month") {
    const start = new Date(now.getFullYear(), now.getMonth() - 1, 1, 0, 0, 0, 0);
    const end = new Date(now.getFullYear(), now.getMonth(), 0, 0, 0, 0, 0);
    return { start: toYmd(start), end: toYmd(end) };
  }
  if (preset === "last_90") {
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 0, 0, 0);
    const start = new Date(end);
    start.setDate(start.getDate() - 89);
    return { start: toYmd(start), end: toYmd(end) };
  }
  const start = new Date(now.getFullYear(), 0, 1, 0, 0, 0, 0);
  const end = new Date(now.getFullYear(), 11, 31, 0, 0, 0, 0);
  return { start: toYmd(start), end: toYmd(end) };
}

function monthKeyOf(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function monthLabelOf(key: string): string {
  const [y, m] = key.split("-");
  const idx = Number(m) - 1;
  return `${MONTHS[idx] ?? m} ${y}`;
}

function inBounds(value: string | null | undefined, startMs: number, endExcl: number): Date | null {
  const date = parseAgendaDate(value);
  if (!date) return null;
  const ms = date.getTime();
  if (ms < startMs || ms >= endExcl) return null;
  return date;
}

export function filterReportEvents<
  T extends { id: number; eventDate: string; status: EventStatus },
>(
  events: readonly T[],
  opts: { startDate: string; endDate: string; includeCancelled?: boolean },
): T[] {
  const start = parseAgendaDate(opts.startDate);
  const end = parseAgendaDate(opts.endDate);
  if (!start || !end) return [];
  const startMs = new Date(start.getFullYear(), start.getMonth(), start.getDate(), 0, 0, 0, 0).getTime();
  const endExcl = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1, 0, 0, 0, 0).getTime();
  if (endExcl <= startMs) return [];
  return events
    .filter((ev) => {
      if (!opts.includeCancelled && ev.status === "cancelado") return false;
      return inBounds(ev.eventDate, startMs, endExcl) !== null;
    })
    .sort(
      (a, b) =>
        (parseAgendaDate(a.eventDate)?.getTime() ?? 0) -
          (parseAgendaDate(b.eventDate)?.getTime() ?? 0) || a.id - b.id,
    );
}

export function buildFinancialReport(input: {
  events: readonly ReportEventInput[];
  quotes: readonly ReportQuoteInput[];
  orders: readonly ReportOrderInput[];
  recipes: readonly ReportRecipeInput[];
  ingredients: readonly ReportIngredientInput[];
  startDate: string;
  endDate: string;
  includeCancelled?: boolean;
}): FinancialReport {
  const start = parseAgendaDate(input.startDate);
  const end = parseAgendaDate(input.endDate);
  const startMs = start
    ? new Date(start.getFullYear(), start.getMonth(), start.getDate(), 0, 0, 0, 0).getTime()
    : 0;
  const endExcl = end
    ? new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1, 0, 0, 0, 0).getTime()
    : 0;

  const recipesById = new Map(input.recipes.map((r) => [r.id, r]));
  const ingredientsById = new Map(input.ingredients.map((i) => [i.id, i]));

  const filteredEvents = filterReportEvents(input.events, {
    startDate: input.startDate,
    endDate: input.endDate,
    includeCancelled: input.includeCancelled,
  });

  const quotesByEvent = new Map<number, ReportQuoteInput[]>();
  for (const quote of input.quotes) {
    const list = quotesByEvent.get(quote.eventId) ?? [];
    list.push(quote);
    quotesByEvent.set(quote.eventId, list);
  }

  const ordersByEvent = new Map<number, ReportOrderInput[]>();
  for (const order of input.orders) {
    if (order.eventId == null) continue;
    const list = ordersByEvent.get(order.eventId) ?? [];
    list.push(order);
    ordersByEvent.set(order.eventId, list);
  }

  const monthlyMap = new Map<string, ReportMonthlyRow>();
  const ensureMonth = (date: Date): ReportMonthlyRow => {
    const key = monthKeyOf(date);
    const existing = monthlyMap.get(key);
    if (existing) return existing;
    const created: ReportMonthlyRow = {
      monthKey: key,
      monthLabel: monthLabelOf(key),
      eventsCount: 0,
      acceptedRevenue: 0,
      collected: 0,
      purchasesCost: 0,
      otherExpenses: 0,
      margin: 0,
    };
    monthlyMap.set(key, created);
    return created;
  };

  const clientMap = new Map<number, ReportClientRow>();
  const recipeMap = new Map<number, { recipeId: number; name: string; events: Set<number>; totalPortions: number }>();

  const eventRows: ReportEventRow[] = filteredEvents.map((event) => {
    const evQuotes = quotesByEvent.get(event.id) ?? [];
    const evOrders = ordersByEvent.get(event.id) ?? [];
    const money = aggregateClientMoney(
      evQuotes.map((q) => {
        const paidFromRows =
          Array.isArray(q.payments) && q.payments.length > 0
            ? q.payments.reduce((sum, p) => sum + normalizeDeposit(p.amount), 0)
            : normalizeDeposit(q.depositAmount);
        return { status: q.status, grandTotal: q.grandTotal, paid: paidFromRows };
      }),
    );

    const estimatedFood = estimateFoodCost(
      event.recipes.map((row) => {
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
      }),
    );

    const op = buildEventOperatingResult({
      acceptedRevenue: money.billed,
      estimatedSale: event.estimatedCost ?? 0,
      estimatedFood,
      expenses: event.expenses,
      orders: evOrders,
    });

    const row: ReportEventRow = {
      eventId: event.id,
      title: event.title,
      eventDate: event.eventDate,
      clientId: event.clientId,
      clientName: event.clientName,
      status: event.status,
      attendees: event.attendees,
      acceptedRevenue: money.billed,
      revenue: op.revenue,
      revenueSource: op.revenueSource,
      paid: money.paid,
      balance: money.balance,
      estimatedFood: op.estimatedFood,
      actualFood: op.actualFood,
      otherCosts: op.otherCosts,
      actualCost: op.actualCost,
      margin: op.margin,
      marginPct: op.marginPct,
      invoiced: op.invoiced,
      openOrders: op.openOrders,
    };

    const evDate = parseAgendaDate(event.eventDate);
    if (evDate) {
      const m = ensureMonth(evDate);
      m.eventsCount += 1;
      m.acceptedRevenue = roundQty(m.acceptedRevenue + money.billed);
      m.purchasesCost = roundQty(m.purchasesCost + op.actualFood);
      m.otherExpenses = roundQty(m.otherExpenses + op.otherCosts);
    }

    const clientEntry = clientMap.get(event.clientId) ?? {
      clientId: event.clientId,
      clientName: event.clientName,
      eventsCount: 0,
      acceptedRevenue: 0,
      paid: 0,
      balance: 0,
      actualCost: 0,
      margin: 0,
    };
    clientEntry.eventsCount += 1;
    clientEntry.acceptedRevenue = roundQty(clientEntry.acceptedRevenue + money.billed);
    clientEntry.paid = roundQty(clientEntry.paid + money.paid);
    clientEntry.balance = roundQty(clientEntry.balance + money.balance);
    clientEntry.actualCost = roundQty(clientEntry.actualCost + op.actualCost);
    clientEntry.margin = roundQty(clientEntry.acceptedRevenue - clientEntry.actualCost);
    clientMap.set(event.clientId, clientEntry);

    for (const r of event.recipes) {
      const portions = Number.isFinite(r.portions) && r.portions > 0 ? Math.round(r.portions) : 0;
      if (portions <= 0) continue;
      const catalog = recipesById.get(r.recipeId);
      const entry = recipeMap.get(r.recipeId) ?? {
        recipeId: r.recipeId,
        name: catalog?.name || r.recipeName || `Receta #${r.recipeId}`,
        events: new Set<number>(),
        totalPortions: 0,
      };
      entry.events.add(event.id);
      entry.totalPortions += portions;
      recipeMap.set(r.recipeId, entry);
    }

    return row;
  });

  // Flujo de caja real por fecha de abono dentro del rango
  if (endExcl > startMs) {
    for (const quote of input.quotes) {
      if (quote.status === "rechazada" || quote.status === "borrador") continue;
      const pays = Array.isArray(quote.payments) && quote.payments.length > 0
        ? quote.payments
        : normalizeDeposit(quote.depositAmount) > 0
          ? [{ amount: normalizeDeposit(quote.depositAmount), paidAt: quote.quoteDate }]
          : [];
      for (const p of pays) {
        const amt = normalizeDeposit(p.amount);
        if (amt <= 0) continue;
        const paidDate = inBounds(p.paidAt, startMs, endExcl);
        if (!paidDate) continue;
        const m = ensureMonth(paidDate);
        m.collected = roundQty(m.collected + amt);
      }
    }
  }

  const monthly = [...monthlyMap.values()]
    .map((m) => ({ ...m, margin: roundQty(m.acceptedRevenue - m.purchasesCost - m.otherExpenses) }))
    .sort((a, b) => a.monthKey.localeCompare(b.monthKey));

  const topClients = [...clientMap.values()].sort(
    (a, b) => b.acceptedRevenue - a.acceptedRevenue || b.eventsCount - a.eventsCount,
  );

  const topRecipes: ReportRecipeRank[] = [...recipeMap.values()]
    .map((entry) => ({
      recipeId: entry.recipeId,
      name: entry.name,
      eventsCount: entry.events.size,
      totalPortions: entry.totalPortions,
    }))
    .sort((a, b) => b.totalPortions - a.totalPortions || b.eventsCount - a.eventsCount);

  const rangeQuotes =
    endExcl > startMs
      ? input.quotes.filter((q) => inBounds(q.quoteDate, startMs, endExcl) !== null)
      : [];
  const acceptedCount = rangeQuotes.filter((q) => q.status === "aceptada").length;
  const rejectedCount = rangeQuotes.filter((q) => q.status === "rechazada").length;
  const pendingCount = rangeQuotes.filter((q) => q.status === "enviada").length;
  const decidedOrSentCount = acceptedCount + rejectedCount + pendingCount;
  const quotedAmount = roundQty(
    rangeQuotes
      .filter((q) => q.status !== "borrador")
      .reduce((sum, q) => sum + Math.max(0, Number(q.grandTotal) || 0), 0),
  );

  const priceChanges: ReportPriceChange[] = [];
  for (const ing of input.ingredients) {
    const history = [...(ing.priceHistory ?? [])].sort((a, b) =>
      a.recordedAt.localeCompare(b.recordedAt),
    );
    if (history.length < 2) continue;
    const first = history[0];
    const last = history[history.length - 1];
    if (!(first.unitPrice > 0) || last.unitPrice === first.unitPrice) continue;
    const delta = roundQty(last.unitPrice - first.unitPrice);
    const deltaPct = Math.round((delta / first.unitPrice) * 1000) / 10;
    priceChanges.push({
      ingredientId: ing.id,
      name: ing.name,
      unit: ing.unit,
      supplierName: ing.supplierName ?? null,
      previousPrice: first.unitPrice,
      currentPrice: last.unitPrice,
      delta,
      deltaPct,
      recordedAt: last.recordedAt,
    });
  }
  priceChanges.sort((a, b) => b.deltaPct - a.deltaPct || b.delta - a.delta);

  const acceptedRevenue = roundQty(eventRows.reduce((s, e) => s + e.acceptedRevenue, 0));
  const projectedRevenue = roundQty(eventRows.reduce((s, e) => s + e.revenue, 0));
  const paid = roundQty(eventRows.reduce((s, e) => s + e.paid, 0));
  const balance = roundQty(eventRows.reduce((s, e) => s + e.balance, 0));
  const estimatedFood = roundQty(eventRows.reduce((s, e) => s + e.estimatedFood, 0));
  const actualFood = roundQty(eventRows.reduce((s, e) => s + e.actualFood, 0));
  const otherCosts = roundQty(eventRows.reduce((s, e) => s + e.otherCosts, 0));
  const actualCost = roundQty(eventRows.reduce((s, e) => s + e.actualCost, 0));
  const margin = roundQty(acceptedRevenue - actualCost);
  const marginPct = acceptedRevenue > 0 ? Math.round((margin / acceptedRevenue) * 1000) / 10 : null;
  const invoiced = roundQty(eventRows.reduce((s, e) => s + e.invoiced, 0));

  return {
    summary: {
      eventsCount: eventRows.length,
      acceptedRevenue,
      projectedRevenue,
      paid,
      balance,
      estimatedFood,
      actualFood,
      otherCosts,
      actualCost,
      margin,
      marginPct,
      invoiced,
    },
    quotes: {
      totalCount: rangeQuotes.length,
      decidedOrSentCount,
      acceptedCount,
      rejectedCount,
      pendingCount,
      conversionRatePct:
        decidedOrSentCount > 0 ? Math.round((acceptedCount / decidedOrSentCount) * 1000) / 10 : null,
      quotedAmount,
      },
    events: eventRows,
    monthly,
    topClients,
    topRecipes,
    priceChanges,
  };
}

export function csvCell(value: string | number | null | undefined, sep = ";"): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@]/.test(text)) {
    text = `'${text}`;
  }
  if (text.includes('"') || text.includes(sep) || text.includes("\n") || text.includes("\r")) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

export function buildEventsReportCsv(rows: readonly ReportEventRow[], sep = ";"): string {
  const header = [
    "Fecha",
    "Evento",
    "Cliente",
    "Estado",
    "Asistentes",
    "Venta aceptada",
    "Pagado",
    "Saldo",
    "Insumos estimados",
    "Compras recibidas",
    "Otros gastos",
    "Costo real",
    "Margen",
    "Margen %",
  ];
  const lines = [header.map((c) => csvCell(c, sep)).join(sep)];
  for (const row of rows) {
    lines.push(
      [
        row.eventDate.slice(0, 10),
        row.title,
        row.clientName,
        row.status,
        row.attendees,
        row.acceptedRevenue,
        row.paid,
        row.balance,
        row.estimatedFood,
        row.actualFood,
        row.otherCosts,
        row.actualCost,
        row.margin ?? "",
        row.marginPct ?? "",
      ]
        .map((c) => csvCell(c, sep))
        .join(sep),
    );
  }
  return `\uFEFF${lines.join("\r\n")}`;
}

export function buildMonthlyReportCsv(rows: readonly ReportMonthlyRow[], sep = ";"): string {
  const header = [
    "Mes",
    "Eventos",
    "Venta aceptada",
    "Cobrado",
    "Compras recibidas",
    "Otros gastos",
    "Margen",
  ];
  const lines = [header.map((c) => csvCell(c, sep)).join(sep)];
  for (const row of rows) {
    lines.push(
      [
        row.monthLabel,
        row.eventsCount,
        row.acceptedRevenue,
        row.collected,
        row.purchasesCost,
        row.otherExpenses,
        row.margin,
      ]
        .map((c) => csvCell(c, sep))
        .join(sep),
    );
  }
  return `\uFEFF${lines.join("\r\n")}`;
}
