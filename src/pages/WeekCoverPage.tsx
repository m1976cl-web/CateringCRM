import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  api,
  formatDate,
  formatDateOnly,
  formatMoney,
  type EventSummary,
  type PurchaseOrder,
  type QuoteSummary,
} from "../api";
import { PageHeader } from "../components/EmptyState";
import { QuoteBadge, StatusBadge } from "../components/StatusBadge";
import { quoteMoney } from "../quoteDisplay";
import { loadCompanySettings } from "../settings";
import {
  buildWeekAgenda,
  weekAgendaBounds,
  type WeekAgendaBalance,
  type WeekAgendaEvent,
  type WeekAgendaPurchase,
} from "../../shared/weekAgenda";

function portionsLabel(portions: number): string {
  return portions === 1 ? "1 porción" : `${portions} porciones`;
}

function purchaseDetail(row: WeekAgendaPurchase): string {
  if (row.kind === "lista") return row.statusLabel;
  const supplier = row.supplierName?.trim() || "Sin proveedor";
  const items = row.itemCount ?? 0;
  const itemLabel = items === 1 ? "1 ítem" : `${items} ítems`;
  return `${supplier} · ${itemLabel} · ${row.statusLabel}`;
}

export function WeekCoverPage() {
  const [now] = useState(() => new Date());
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [quotes, setQuotes] = useState<QuoteSummary[]>([]);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      setLoading(true);
      setError("");
      try {
        const [eventRows, quoteRows, orderRows] = await Promise.all([
          api.listEvents(),
          api.listQuotes(),
          api.listPurchaseOrders(),
        ]);
        if (!alive) return;
        setEvents(eventRows);
        setQuotes(quoteRows);
        setOrders(orderRows);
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
    const settings = loadCompanySettings();
    return buildWeekAgenda({
      now,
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
  }, [events, now, orders, quotes]);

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
        subtitle={`Del ${formatDateOnly(bounds.start)} al ${formatDateOnly(lastDay)}. Eventos, compras pendientes y saldos por cobrar.`}
      />

      <div className="stat-grid">
        <div className="stat">
          <strong>{agenda.events.length}</strong>
          <span>Eventos</span>
        </div>
        <div className="stat">
          <strong>{agenda.purchases.length}</strong>
          <span>Compras pendientes</span>
        </div>
        <div className="stat">
          <strong>{formatMoney(balanceTotal)}</strong>
          <span>Por cobrar</span>
        </div>
      </div>

      <section className="panel" style={{ marginBottom: 16 }}>
        <h2>Eventos</h2>
        {agenda.events.length === 0 ? (
          <p className="meta">No hay eventos en los próximos 7 días.</p>
        ) : (
          <EventList events={agenda.events} />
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

      <section className="panel">
        <h2>Saldos por cobrar</h2>
        <p className="meta">Total cotizado menos abonos, en pesos.</p>
        {agenda.balances.length === 0 ? (
          <p className="meta">No hay saldos por cobrar.</p>
        ) : (
          <BalanceList rows={agenda.balances} total={balanceTotal} />
        )}
      </section>
    </div>
  );
}

function EventList({ events }: { events: WeekAgendaEvent[] }) {
  return (
    <div className="list" style={{ marginTop: 12 }}>
      {events.map((event) => (
        <div key={event.id} className="list-item">
          <div>
            <h3>{event.title}</h3>
            <div className="meta">
              {formatDate(event.eventDate)} · {event.clientName} · {portionsLabel(event.portions)}
            </div>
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
      ))}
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
