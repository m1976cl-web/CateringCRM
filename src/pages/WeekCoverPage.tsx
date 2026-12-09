import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  api,
  formatDate,
  formatDateOnly,
  formatMoney,
  getDataMode,
  type EventSummary,
  type Ingredient,
  type PurchaseOrder,
  type QuoteSummary,
} from "../api";
import { useAuth } from "../components/AuthGate";
import { PageHeader } from "../components/EmptyState";
import { ReadinessMarks } from "../components/ReadinessMarks";
import { QuoteBadge, StatusBadge } from "../components/StatusBadge";
import { quoteMoney } from "../quoteDisplay";
import { loadCompanySettings } from "../settings";
import { isLowStock } from "../../shared/flowUsability";
import { isOpenPurchaseStatus } from "../../shared/procurement";
import { canEditClients, canEditQuotes } from "../../shared/roles";
import {
  buildWeekAgenda,
  weekAgendaBounds,
  type WeekAgendaBalance,
  type WeekAgendaEvent,
  type WeekAgendaPurchase,
} from "../../shared/weekAgenda";

function attendeesLabel(count: number): string {
  return count === 1 ? "1 persona" : `${count} personas`;
}

function purchaseDetail(row: WeekAgendaPurchase): string {
  if (row.kind === "lista") return row.statusLabel;
  const supplier = row.supplierName?.trim() || "Sin proveedor";
  const items = row.itemCount ?? 0;
  const itemLabel = items === 1 ? "1 ítem" : `${items} ítems`;
  return `${supplier} · ${itemLabel} · ${row.statusLabel}`;
}

export function WeekCoverPage() {
  const { user } = useAuth();
  const showMoney = canEditQuotes(user.role);
  const mode = getDataMode();
  const [now] = useState(() => new Date());
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [quotes, setQuotes] = useState<QuoteSummary[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [settings, setSettings] = useState(() => loadCompanySettings());
  const [empty, setEmpty] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      setError("");
      try {
        const [isEmpty, eventRows, quoteRows, ingRows, orderRows, company] = await Promise.all([
          api.isEmpty(),
          api.listEvents(),
          api.listQuotes(),
          api.listIngredients(),
          api.listPurchaseOrders(),
          api.getCompanySettings(),
        ]);
        if (!alive) return;
        setEmpty(isEmpty);
        setEvents(eventRows);
        setQuotes(quoteRows);
        setIngredients(ingRows);
        setOrders(orderRows);
        setSettings(company);
      } catch (e) {
        if (!alive) return;
        setError(e instanceof Error ? e.message : "No se pudo cargar la portada.");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const agenda = useMemo(() => {
    return buildWeekAgenda({
      now,
      includeBalances: showMoney,
      events: events.map((event) => ({
        id: event.id,
        title: event.title,
        eventDate: event.eventDate,
        clientName: event.clientName,
        portions: event.attendees,
        status: event.status,
        shopping: event.readiness.shopping,
      })),
      orders: orders.map((order) => ({
        id: order.id,
        eventId: order.eventId,
        status: order.status,
        supplierName: order.supplierName,
        eventTitle: order.eventTitle,
        itemCount: order.items.length,
      })),
      quotes: quotes.map((quote) => ({
        id: quote.id,
        eventId: quote.eventId,
        quoteNumber: quote.quoteNumber,
        clientName: quote.clientName,
        eventTitle: quote.eventTitle,
        status: quote.status,
        total: quoteMoney(quote, settings).total,
        payments: quote.payments,
        depositAmount: quote.depositAmount,
      })),
    });
  }, [events, now, orders, quotes, settings, showMoney]);

  const eventsById = useMemo(() => new Map(events.map((ev) => [ev.id, ev])), [events]);
  const weekOrderIds = useMemo(
    () =>
      new Set(
        agenda.purchases
          .map((row) => row.orderId)
          .filter((id): id is number => id != null),
      ),
    [agenda.purchases],
  );
  const otherOpenOrders = useMemo(
    () => orders.filter((order) => isOpenPurchaseStatus(order.status) && !weekOrderIds.has(order.id)),
    [orders, weekOrderIds],
  );
  const lowStock = useMemo(
    () => ingredients.filter((i) => isLowStock(i.stockQty ?? 0, i.minStock ?? 0)),
    [ingredients],
  );
  const zeroStock = useMemo(() => {
    if (lowStock.length > 0) return [];
    const usesStock = ingredients.some((i) => (i.stockQty ?? 0) > 0);
    if (!usesStock) return [];
    return ingredients.filter((i) => (i.stockQty ?? 0) <= 0 && (i.minStock ?? 0) <= 0);
  }, [ingredients, lowStock.length]);

  const bounds = weekAgendaBounds(now);
  const lastDay = new Date(bounds.end);
  lastDay.setDate(lastDay.getDate() - 1);
  const balanceTotal = agenda.balances.reduce((sum, row) => sum + row.balance, 0);

  if (loading) return <div className="loading">Cargando los próximos 7 días…</div>;
  if (error) return <div className="error-box">{error}</div>;

  return (
    <div>
      <PageHeader
        title="Próximos 7 días"
        subtitle={
          showMoney
            ? `Del ${formatDateOnly(bounds.start)} al ${formatDateOnly(lastDay)}. Eventos, compras pendientes y saldos por cobrar.`
            : `Del ${formatDateOnly(bounds.start)} al ${formatDateOnly(lastDay)}. Eventos y compras pendientes.`
        }
      />

      {mode === "static" ? (
        <section className="panel" style={{ marginBottom: 16 }}>
          <h2>Activa la nube para el equipo</h2>
          <p className="meta">
            Ahora mismo los datos quedan solo en este dispositivo. Para que el celular y el PC
            vean lo mismo, conecta Supabase (pasos en Ajustes).
          </p>
          <Link className="btn primary" to="/ajustes">
            Ir a Ajustes
          </Link>
        </section>
      ) : null}

      {empty ? (
        <section className="panel" style={{ marginBottom: 16 }}>
          <h2>Empieza aquí</h2>
          <p className="meta">
            El CRM está vacío. El primer paso es un cliente: sin cliente no se puede guardar un
            evento, ni armar compras o cotizaciones.
          </p>
          <Link className="btn primary" to="/clientes">
            Crear el primer cliente
          </Link>
        </section>
      ) : null}

      <div className="quick-actions">
        <Link className="btn primary" to="/eventos/nuevo">
          Nuevo evento
        </Link>
        {canEditClients(user.role) ? (
          <Link className="btn" to="/clientes">
            Agregar cliente
          </Link>
        ) : null}
        <Link className="btn" to="/compras">
          Lista de compras
        </Link>
        <Link className="btn" to="/produccion-semanal">
          Producción semanal
        </Link>
        {showMoney ? (
          <>
            <Link className="btn" to="/cotizaciones">
              Cotizaciones
            </Link>
            <Link className="btn" to="/cobranza">
              Cobranza
            </Link>
          </>
        ) : null}
      </div>

      <div className="stat-grid">
        <div className="stat">
          <strong>{agenda.events.length}</strong>
          <span>Eventos</span>
        </div>
        <div className="stat">
          <strong>{agenda.purchases.length}</strong>
          <span>Compras pendientes</span>
        </div>
        {showMoney ? (
          <div className="stat">
            <strong>{formatMoney(balanceTotal)}</strong>
            <span>Por cobrar</span>
          </div>
        ) : null}
      </div>

      <section className="panel" style={{ marginBottom: 16 }}>
        <h2>Eventos</h2>
        {agenda.events.length === 0 ? (
          <p className="meta">No hay eventos en los próximos 7 días.</p>
        ) : (
          <EventList events={agenda.events} eventsById={eventsById} quotes={quotes} />
        )}
      </section>

      <section className="panel" style={{ marginBottom: 16 }}>
        <h2>Compras pendientes</h2>
        {agenda.purchases.length === 0 ? (
          <p className="meta">No hay compras pendientes en estos eventos.</p>
        ) : (
          <div className="list" style={{ marginTop: 12 }}>
            {agenda.purchases.map((row) => (
              <Link key={row.key} to={`/compras/${row.eventId}`} className="list-item">
                <div>
                  <h3>{row.eventTitle}</h3>
                  <div className="meta">
                    {row.clientName} · {formatDate(row.eventDate)} · {purchaseDetail(row)}
                  </div>
                </div>
              </Link>
            ))}
          </div>
        )}
      </section>

      {showMoney ? (
        <section className="panel" style={{ marginBottom: 16 }}>
          <h2>Saldos por cobrar</h2>
          <p className="meta">Total cotizado menos abonos, en pesos.</p>
          {agenda.balances.length === 0 ? (
            <p className="meta">No hay saldos por cobrar.</p>
          ) : (
            <BalanceList rows={agenda.balances} total={balanceTotal} />
          )}
        </section>
      ) : null}

      {otherOpenOrders.length > 0 ? (
        <section className="panel" style={{ marginBottom: 16 }}>
          <h2>Otras órdenes sin recibir</h2>
          <p className="meta">
            {otherOpenOrders.length} orden(es) enviadas de fechas posteriores o sin evento asignado.
          </p>
          <div className="list" style={{ marginTop: 12 }}>
            {otherOpenOrders.slice(0, 8).map((order) => (
              <Link
                key={order.id}
                to={order.eventId ? `/compras/${order.eventId}` : "/compras"}
                className="list-item"
              >
                <div>
                  <h3>{order.supplierName || "Sin proveedor"}</h3>
                  <div className="meta">
                    {order.eventTitle || "Sin evento"} · {order.items.length} ítem(s)
                  </div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {lowStock.length > 0 ? (
        <section className="panel" style={{ marginBottom: 16 }}>
          <h2>Por reponer</h2>
          <p className="meta">{lowStock.length} ingrediente(s) en el mínimo o por debajo.</p>
          <div className="chip-row" style={{ marginTop: 8 }}>
            {lowStock.slice(0, 12).map((i) => (
              <Link key={i.id} to={`/ingredientes?editar=${i.id}`} className="badge tone-warn">
                {i.name} · hay {i.stockQty ?? 0}, mínimo {i.minStock}
              </Link>
            ))}
          </div>
        </section>
      ) : null}

      {zeroStock.length > 0 ? (
        <section className="panel">
          <h2>Stock en cero</h2>
          <p className="meta">
            {zeroStock.length} ingrediente(s) sin stock. La lista de compras los pedirá completos.
          </p>
          <div className="chip-row" style={{ marginTop: 8 }}>
            {zeroStock.slice(0, 12).map((i) => (
              <Link key={i.id} to={`/ingredientes?editar=${i.id}`} className="badge tone-warn">
                {i.name}
              </Link>
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function EventList({
  events,
  eventsById,
  quotes,
}: {
  events: WeekAgendaEvent[];
  eventsById: Map<number, EventSummary>;
  quotes: QuoteSummary[];
}) {
  return (
    <div className="list" style={{ marginTop: 12 }}>
      {events.map((event) => {
        const full = eventsById.get(event.id);
        return (
          <div key={event.id} className="list-item">
            <div>
              <h3>{event.title}</h3>
              <div className="meta">
                {formatDate(event.eventDate)} · {event.clientName} · {attendeesLabel(event.portions)}
              </div>
              {full ? <ReadinessMarks event={full} quotes={quotes} /> : null}
            </div>
            <div className="page-actions">
              <StatusBadge status={event.status} />
              <Link className="btn" to={`/eventos/${event.id}`}>
                Ver evento
              </Link>
              <Link className="btn" to={`/eventos/${event.id}/hoja`}>
                Hoja del día
              </Link>
            </div>
          </div>
        );
      })}
    </div>
  );
}

function BalanceList({ rows, total }: { rows: WeekAgendaBalance[]; total: number }) {
  return (
    <div className="list" style={{ marginTop: 12 }}>
      <p className="meta">Total por cobrar {formatMoney(total)}.</p>
      {rows.map((row) => (
        <Link key={row.quoteId} to={`/cotizaciones?cotizacion=${row.quoteId}`} className="list-item">
          <div>
            <h3>
              {row.clientName} — {formatMoney(row.balance)}
            </h3>
            <div className="meta">
              {row.quoteNumber || `Cotización #${row.quoteId}`} · {row.eventTitle} · cotizado{" "}
              {formatMoney(row.quotedTotal)} · abonos {formatMoney(row.paid)}
            </div>
          </div>
          <QuoteBadge status={row.status} />
        </Link>
      ))}
    </div>
  );
}
