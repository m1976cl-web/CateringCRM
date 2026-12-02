import { calendarDay } from "./quoteOffer";
import { normalizeDeposit, quoteBalance, sumPayments } from "./quoteLifecycle";
import { PAYMENT_METHOD_LABELS, isPaymentMethod, quoteTotal, type QuoteItem } from "./types";
import { whatsappPhoneUrl, whatsappTextUrl } from "./whatsapp";

export const MISSING = "—";

const INTERNAL_NOTE = /margen|costo\s+de\s+ingredientes|costo\s+ingredientes|food\s*cost|costo\s+interno/i;

export type ClientQuoteTotals = {
  net: number;
  iva: number;
  total: number;
  addIva: boolean;
  ivaRate: number;
  deposit: number;
  balance: number;
};

export type ClientQuoteLine = {
  description: string;
  quantityLabel: string;
  unitPrice: number | null;
  subtotal: number | null;
};

export type ClientQuotePaymentLine = {
  when: string;
  method: string;
  amount: number | null;
  notes: string | null;
};

export type ClientQuoteDocument = {
  companyName: string | null;
  companyMeta: string | null;
  quoteNumberLabel: string;
  quoteDateLabel: string;
  versionLabel: string;
  validUntilLabel: string | null;
  clientName: string;
  clientCompany: string;
  clientPhone: string;
  clientEmail: string;
  eventTitle: string;
  eventDateLabel: string;
  locationLabel: string;
  attendeesLabel: string;
  lines: ClientQuoteLine[];
  totals: ClientQuoteTotals;
  payments: ClientQuotePaymentLine[];
  notes: string | null;
  conditions: string | null;
};

export type ClientQuoteSource = {
  id?: number | null;
  quoteNumber?: string | null;
  quoteDate?: string | null;
  version?: number | null;
  validUntil?: string | null;
  items?: Array<{
    description?: string | null;
    quantity?: number | null;
    unitPrice?: number | null;
  }> | null;
  total?: number | null;
  notes?: string | null;
  payments?: Array<{
    amount?: number | null;
    paidAt?: string | null;
    method?: string | null;
    notes?: string | null;
  }> | null;
  depositAmount?: number | null;
  foodCost?: number | null;
  margin?: number | null;
  eventTitle?: string | null;
  eventDate?: string | null;
  location?: string | null;
  attendees?: number | null;
  clientName?: string | null;
  clientCompany?: string | null;
  clientPhone?: string | null;
  clientEmail?: string | null;
  companyName?: string | null;
  companyPhone?: string | null;
  companyEmail?: string | null;
  companyAddress?: string | null;
  conditions?: string | null;
  addIva?: boolean;
  ivaRate?: number;
};

export function formatClp(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return MISSING;
  return new Intl.NumberFormat("es-CL", {
    style: "currency",
    currency: "CLP",
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatQuoteDateTime(value: string | null | undefined): string {
  if (!value || !value.trim()) return MISSING;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return MISSING;
  return new Intl.DateTimeFormat("es-CL", {
    timeZone: "America/Santiago",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatQuoteDay(value: string | null | undefined): string | null {
  if (!value || !value.trim()) return null;
  const day = calendarDay(value);
  if (!day) return null;
  const date = new Date(`${day}T12:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat("es-CL", {
    timeZone: "UTC",
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(date);
}

export function clientQuotePaid(input: {
  payments?: Array<{ amount?: number | null }> | null;
  depositAmount?: number | null;
}): number {
  if (Array.isArray(input.payments) && input.payments.length > 0) {
    return sumPayments(input.payments.map((row) => ({ amount: Number(row.amount) })));
  }
  return normalizeDeposit(input.depositAmount ?? 0);
}

export function clientQuoteTotals(
  netInput: number,
  paidInput: number,
  tax?: { addIva?: boolean; ivaRate?: number },
): ClientQuoteTotals {
  const net = Number.isFinite(netInput) ? netInput : 0;
  const addIva = Boolean(tax?.addIva);
  const ivaRate = tax?.ivaRate && tax.ivaRate > 0 ? tax.ivaRate : 19;
  const iva = addIva ? Math.round(net * (ivaRate / 100)) : 0;
  const grand = addIva ? net + iva : net;
  const bal = quoteBalance(grand, Number.isFinite(paidInput) ? paidInput : 0);
  return {
    net,
    iva,
    total: grand,
    addIva,
    ivaRate,
    deposit: bal.deposit,
    balance: bal.balance,
  };
}

function present(value: string | null | undefined): string {
  const text = value?.trim() ?? "";
  if (!text || text === MISSING || text === "-") return "";
  return text;
}

function display(value: string | null | undefined): string {
  return present(value) || MISSING;
}

function clientSafeText(value: string | null | undefined): string | null {
  if (!value) return null;
  const kept = value
    .split("\n")
    .filter((line) => line.trim() && !INTERNAL_NOTE.test(line))
    .join("\n")
    .trim();
  return kept || null;
}

function formatQty(value: number): string {
  return new Intl.NumberFormat("es-CL", { maximumFractionDigits: 2 }).format(value);
}

function attendeesLabel(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value) || value < 0) return MISSING;
  const count = Math.round(value);
  return count === 1 ? "1 asistente" : `${count} asistentes`;
}

function quoteNumberLabel(input: ClientQuoteSource): string {
  const number = present(input.quoteNumber);
  if (number) return number;
  if (typeof input.id === "number" && Number.isInteger(input.id) && input.id > 0) return `#${input.id}`;
  return MISSING;
}

function versionLabel(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 1) return MISSING;
  return String(value);
}

function optionalNumber(value: number | null | undefined): number | null {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

function lineFrom(item: {
  description?: string | null;
  quantity?: number | null;
  unitPrice?: number | null;
}): ClientQuoteLine {
  const quantity = optionalNumber(item.quantity);
  const unitPrice = optionalNumber(item.unitPrice);
  return {
    description: display(item.description),
    quantityLabel: quantity == null ? MISSING : formatQty(quantity),
    unitPrice,
    subtotal: quantity != null && unitPrice != null ? quantity * unitPrice : null,
  };
}

function paymentLine(row: {
  amount?: number | null;
  paidAt?: string | null;
  method?: string | null;
  notes?: string | null;
}): ClientQuotePaymentLine {
  return {
    when: formatQuoteDateTime(row.paidAt),
    method: isPaymentMethod(row.method) ? PAYMENT_METHOD_LABELS[row.method] : MISSING,
    amount: optionalNumber(row.amount),
    notes: clientSafeText(row.notes ?? null),
  };
}

export function buildClientQuoteDocument(input: ClientQuoteSource): ClientQuoteDocument {
  const items = input.items ?? [];
  const net =
    input.total != null && Number.isFinite(Number(input.total))
      ? Number(input.total)
      : quoteTotal(
          items.map(
            (item): QuoteItem => ({
              description: item.description ?? "",
              quantity: Number.isFinite(Number(item.quantity)) ? Number(item.quantity) : 0,
              unitPrice: Number.isFinite(Number(item.unitPrice)) ? Number(item.unitPrice) : 0,
            }),
          ),
        );
  const paid = clientQuotePaid({
    payments: input.payments ?? undefined,
    depositAmount: input.depositAmount,
  });
  const companyMeta = [input.companyPhone, input.companyEmail, input.companyAddress]
    .map((part) => present(part))
    .filter(Boolean)
    .join(" · ");

  return {
    companyName: present(input.companyName) || null,
    companyMeta: companyMeta || null,
    quoteNumberLabel: quoteNumberLabel(input),
    quoteDateLabel: formatQuoteDateTime(input.quoteDate),
    versionLabel: versionLabel(input.version),
    validUntilLabel: formatQuoteDay(input.validUntil),
    clientName: display(input.clientName),
    clientCompany: display(input.clientCompany),
    clientPhone: display(input.clientPhone),
    clientEmail: display(input.clientEmail),
    eventTitle: display(input.eventTitle),
    eventDateLabel: formatQuoteDateTime(input.eventDate),
    locationLabel: display(input.location),
    attendeesLabel: attendeesLabel(input.attendees),
    lines: items.map(lineFrom),
    totals: clientQuoteTotals(net, paid, { addIva: input.addIva, ivaRate: input.ivaRate }),
    payments: (input.payments ?? []).map(paymentLine),
    notes: clientSafeText(input.notes),
    conditions: clientSafeText(input.conditions),
  };
}

export function whatsappQuoteMessage(input: {
  clientName?: string | null;
  companyName?: string | null;
  eventTitle?: string | null;
  eventDateLabel?: string | null;
  total: number;
  balance: number;
  publicUrl?: string | null;
}): string {
  const name = present(input.clientName);
  const event = present(input.eventTitle) || MISSING;
  const date = present(input.eventDateLabel) || MISSING;
  const company = present(input.companyName);
  const intro = company
    ? `Te envío la cotización de ${company} para el evento ${event} (${date}).`
    : `Te envío la cotización para el evento ${event} (${date}).`;
  const lines = [
    name ? `Hola ${name},` : "Hola,",
    "",
    intro,
    "",
    `Total: ${formatClp(input.total)}`,
    `Saldo pendiente: ${formatClp(input.balance)}`,
  ];
  const url = present(input.publicUrl);
  if (url) lines.push("", url);
  return lines.join("\n");
}

export function quoteWhatsappHref(phone: string | null | undefined, text: string): string {
  return whatsappPhoneUrl(phone ?? "", text) ?? whatsappTextUrl(text);
}
