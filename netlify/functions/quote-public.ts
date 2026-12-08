import type { Config, Context } from "@netlify/functions";
import { asc, eq } from "drizzle-orm";
import { db } from "../../db";
import { clients, companySettings, events, quotes } from "../../db/schema";
import { normalizeCompanySettings } from "../../shared/companySettings";
import { isQuoteSuperseded } from "../../shared/quoteHistory";
import { isQuoteOfferOpen } from "../../shared/quoteOffer";
import { error, json } from "./_shared/http";
import { syncEventFromQuote } from "./_shared/quoteLifecycle";

async function loadPublic(token: string) {
  const [row] = await db
    .select({
      id: quotes.id,
      eventId: quotes.eventId,
      quoteNumber: quotes.quoteNumber,
      quoteDate: quotes.quoteDate,
      items: quotes.items,
      total: quotes.total,
      notes: quotes.notes,
      status: quotes.status,
      version: quotes.version,
      validUntil: quotes.validUntil,
      eventTitle: events.title,
      eventDate: events.eventDate,
      location: events.location,
      attendees: events.attendees,
      clientName: clients.name,
      clientCompany: clients.company,
    })
    .from(quotes)
    .innerJoin(events, eq(quotes.eventId, events.id))
    .innerJoin(clients, eq(events.clientId, clients.id))
    .where(eq(quotes.publicToken, token))
    .limit(1);
  if (!row) return null;
  const history = await db
    .select({
      version: quotes.version,
      quoteDate: quotes.quoteDate,
      total: quotes.total,
      status: quotes.status,
    })
    .from(quotes)
    .where(eq(quotes.eventId, row.eventId))
    .orderBy(asc(quotes.version));
  const [settingsRow] = await db
    .select()
    .from(companySettings)
    .where(eq(companySettings.id, 1))
    .limit(1);
  return {
    id: row.id,
    quoteNumber: row.quoteNumber,
    quoteDate: row.quoteDate,
    items: row.items,
    total: row.total,
    notes: row.notes,
    status: row.status,
    version: row.version,
    validUntil: row.validUntil,
    eventTitle: row.eventTitle,
    eventDate: row.eventDate,
    location: row.location,
    attendees: row.attendees,
    clientName: row.clientName,
    clientCompany: row.clientCompany,
    company: normalizeCompanySettings(settingsRow),
    superseded: isQuoteSuperseded(
      row.version,
      history.map((item) => item.version),
    ),
    history,
  };
}

export default async (req: Request, context: Context) => {
  const token = String(context.params?.token ?? "").trim();
  if (!token) return error("Enlace no válido", 400);

  if (req.method === "GET") {
    const row = await loadPublic(token);
    if (!row) return error("Cotización no encontrada", 404);
    return json(row);
  }

  if (req.method === "POST") {
    const body = (await req.json().catch(() => ({}))) as { action?: string };
    const [current] = await db
      .select({
        id: quotes.id,
        eventId: quotes.eventId,
        validUntil: quotes.validUntil,
        version: quotes.version,
        status: quotes.status,
      })
      .from(quotes)
      .where(eq(quotes.publicToken, token))
      .limit(1);
    if (!current) return error("Cotización no encontrada", 404);
    if (current.status === "aceptada" || current.status === "rechazada") {
      return error("Esta cotización ya fue respondida", 409);
    }
    const newer = await db
      .select({ version: quotes.version })
      .from(quotes)
      .where(eq(quotes.eventId, current.eventId));
    if (isQuoteSuperseded(current.version, newer.map((item) => item.version))) {
      return error("Esta versión fue reemplazada. Pide el enlace de la más nueva.", 409);
    }
    if (!isQuoteOfferOpen(current.validUntil)) {
      return error("Esta cotización ya no está vigente", 410);
    }
    const action = body.action;
    if (action !== "accept" && action !== "reject") return error("Acción no válida");
    const status = action === "accept" ? "aceptada" : "rechazada";
    await db.update(quotes).set({ status }).where(eq(quotes.id, current.id));
    if (status === "aceptada") await syncEventFromQuote(current.eventId, status);
    const row = await loadPublic(token);
    return json(row);
  }

  return error("Método no permitido", 405);
};

export const config: Config = {
  path: "/api/public/quotes/:token",
  method: ["GET", "POST"],
};
