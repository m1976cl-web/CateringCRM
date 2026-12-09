import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  api,
  formatDateOnly,
  formatMoney,
  type EventDetail,
  type EventSummary,
  type Ingredient,
  type PurchaseOrder,
  type QuoteSummary,
  type Recipe,
} from "../api";
import { useAuth } from "../components/AuthGate";
import { EmptyState, PageHeader } from "../components/EmptyState";
import { StatusBadge } from "../components/StatusBadge";
import { quoteMoney } from "../quoteDisplay";
import { loadCompanySettings } from "../settings";
import { canEditQuotes } from "../../shared/roles";
import {
  buildEventsReportCsv,
  buildFinancialReport,
  buildMonthlyReportCsv,
  defaultReportRange,
  filterReportEvents,
  presetReportRange,
  type ReportEventInput,
} from "../../shared/reports";

function downloadCsv(filename: string, content: string) {
  const blob = new Blob([content], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export function ReportsPage() {
  const { user } = useAuth();
  const allowed = canEditQuotes(user.role);
  const initialRange = useMemo(() => defaultReportRange(), []);
  const [startDate, setStartDate] = useState(initialRange.start);
  const [endDate, setEndDate] = useState(initialRange.end);
  const [includeCancelled, setIncludeCancelled] = useState(false);

  const [events, setEvents] = useState<EventSummary[]>([]);
  const [quotes, setQuotes] = useState<QuoteSummary[]>([]);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [settings, setSettings] = useState(() => loadCompanySettings());
  const [detailsById, setDetailsById] = useState<Map<number, EventDetail>>(() => new Map());
  const loadedRef = useRef<Set<number>>(new Set());

  const [loading, setLoading] = useState(true);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!allowed) return;
    let alive = true;
    (async () => {
      try {
        const [evs, qs, pos, recs, ings, cfg] = await Promise.all([
          api.listEvents(),
          api.listQuotes(),
          api.listPurchaseOrders(),
          api.listRecipes(),
          api.listIngredients(),
          api.getCompanySettings(),
        ]);
        if (!alive) return;
        setEvents(evs);
        setQuotes(qs);
        setOrders(pos);
        setRecipes(recs);
        setIngredients(ings);
        setSettings(cfg);
        setError("");
      } catch (err) {
        if (alive) {
          setError(err instanceof Error ? err.message : "No se pudieron cargar los reportes.");
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [allowed]);

  const rangeSummaries = useMemo(
    () => filterReportEvents(events, { startDate, endDate, includeCancelled }),
    [events, startDate, endDate, includeCancelled],
  );

  useEffect(() => {
    if (!allowed) return;
    const missing = rangeSummaries.map((e) => e.id).filter((id) => !loadedRef.current.has(id));
    if (missing.length === 0) return;

    let alive = true;
    setLoadingDetails(true);
    void (async () => {
      try {
        const fetched = await Promise.all(missing.map((id) => api.getEvent(id)));
        if (!alive) return;
        for (const ev of fetched) loadedRef.current.add(ev.id);
        setDetailsById((prev) => {
          const next = new Map(prev);
          for (const ev of fetched) next.set(ev.id, ev);
          return next;
        });
      } catch (err) {
        if (alive) {
          setError(
            err instanceof Error
              ? err.message
              : "No se pudieron cargar los gastos y menús de los eventos.",
          );
        }
      } finally {
        if (alive) setLoadingDetails(false);
      }
    })();

    return () => {
      alive = false;
    };
  }, [allowed, rangeSummaries]);

  const report = useMemo(() => {
    const detailedEvents: ReportEventInput[] = rangeSummaries.map((ev) => {
      const detail = detailsById.get(ev.id);
      return {
        id: ev.id,
        clientId: ev.clientId,
        clientName: ev.clientName,
        title: ev.title,
        eventDate: ev.eventDate,
        status: ev.status,
        attendees: ev.attendees,
        estimatedCost: ev.estimatedCost,
        expenses: detail?.expenses ?? [],
        recipes: detail?.recipes ?? [],
      };
    });

    return buildFinancialReport({
      events: detailedEvents,
      quotes: quotes.map((q) => ({
        id: q.id,
        eventId: q.eventId,
        quoteNumber: q.quoteNumber,
        quoteDate: q.quoteDate,
        status: q.status,
        grandTotal: quoteMoney(q, settings).total,
        depositAmount: q.depositAmount,
        payments: q.payments,
      })),
      orders,
      recipes,
      ingredients,
      startDate,
      endDate,
      includeCancelled,
    });
  }, [
    rangeSummaries,
    detailsById,
    quotes,
    settings,
    orders,
    recipes,
    ingredients,
    startDate,
    endDate,
    includeCancelled,
  ]);

  if (!allowed) {
    return (
      <div className="empty">
        <h2>Reportes</h2>
        <p>El rol de cocina no ve reportes financieros ni márgenes.</p>
      </div>
    );
  }

  function applyPreset(preset: "this_month" | "prev_month" | "last_90" | "this_year") {
    const next = presetReportRange(preset);
    setStartDate(next.start);
    setEndDate(next.end);
  }

  const rangeLabel = `Del ${formatDateOnly(`${startDate}T12:00:00`)} al ${formatDateOnly(`${endDate}T12:00:00`)}`;

  return (
    <div>
      <PageHeader
        title="Reportes"
        subtitle={`${rangeLabel} · Rentabilidad, cobranza, flujo mensual y variación de insumos.`}
        actions={
          <div className="page-actions">
            <button
              type="button"
              className="btn"
              disabled={report.events.length === 0}
              onClick={() =>
                downloadCsv(
                  `cateringcrm-eventos-${startDate}-a-${endDate}.csv`,
                  buildEventsReportCsv(report.events),
                )
              }
            >
              CSV eventos
            </button>
            <button
              type="button"
              className="btn"
              disabled={report.monthly.length === 0}
              onClick={() =>
                downloadCsv(
                  `cateringcrm-mensual-${startDate}-a-${endDate}.csv`,
                  buildMonthlyReportCsv(report.monthly),
                )
              }
            >
              CSV mensual
            </button>
            <button type="button" className="btn primary" onClick={() => window.print()}>
              Imprimir
            </button>
          </div>
        }
      />

      <section className="panel no-print" style={{ marginBottom: 16 }}>
        <div className="chips" style={{ marginBottom: 12 }}>
          <button type="button" className="chip" onClick={() => applyPreset("this_month")}>
            Este mes
          </button>
          <button type="button" className="chip" onClick={() => applyPreset("prev_month")}>
            Mes anterior
          </button>
          <button type="button" className="chip" onClick={() => applyPreset("last_90")}>
            Últimos 90 días
          </button>
          <button type="button" className="chip" onClick={() => applyPreset("this_year")}>
            Este año
          </button>
        </div>
        <div className="grid-2">
          <label className="field">
            <span className="field-label">Desde</span>
            <input type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} />
          </label>
          <label className="field">
            <span className="field-label">Hasta</span>
            <input type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} />
          </label>
        </div>
        <label className="inline-row" style={{ marginTop: 10, alignItems: "center" }}>
          <input
            type="checkbox"
            checked={includeCancelled}
            onChange={(e) => setIncludeCancelled(e.target.checked)}
          />
          Incluir eventos cancelados
        </label>
      </section>

      {error ? <div className="error-box">{error}</div> : null}
      {loading || loadingDetails ? (
        <div className="loading">Calculando reportes…</div>
      ) : (
        <div className="stack">
          <div className="stat-grid">
            <div className="stat">
              <strong>{formatMoney(report.summary.acceptedRevenue)}</strong>
              <span>Venta aceptada ({report.summary.eventsCount} ev.)</span>
            </div>
            <div className="stat">
              <strong>{formatMoney(report.summary.paid)}</strong>
              <span>Cobrado</span>
            </div>
            <div className="stat">
              <strong>{formatMoney(report.summary.balance)}</strong>
              <span>Saldo por cobrar</span>
            </div>
            <div className="stat">
              <strong>{formatMoney(report.summary.actualCost)}</strong>
              <span>Costo real (compras + gastos)</span>
            </div>
            <div className="stat">
              <strong>
                {formatMoney(report.summary.margin)}
                {report.summary.marginPct != null ? ` (${report.summary.marginPct}%)` : ""}
              </strong>
              <span>Margen bruto</span>
            </div>
            <div className="stat">
              <strong>
                {report.quotes.conversionRatePct != null
                  ? `${report.quotes.conversionRatePct}%`
                  : "—"}
              </strong>
              <span>
                Conversión ({report.quotes.acceptedCount}/{report.quotes.decidedOrSentCount})
              </span>
            </div>
          </div>

          <section className="panel">
            <h2>Flujo mensual</h2>
            <p className="meta">
              Cobrado agrupa los abonos según la fecha real de pago dentro del rango; el margen
              resta compras recibidas y gastos a la venta aceptada de los eventos del mes.
            </p>
            {report.monthly.length === 0 ? (
              <p className="meta">No hay movimientos ni eventos en este rango.</p>
            ) : (
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data">
                  <thead>
                    <tr>
                      <th>Mes</th>
                      <th>Eventos</th>
                      <th>Venta aceptada</th>
                      <th>Cobrado en el mes</th>
                      <th>Compras</th>
                      <th>Gastos</th>
                      <th>Margen</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.monthly.map((m) => (
                      <tr key={m.monthKey}>
                        <td>{m.monthLabel}</td>
                        <td>{m.eventsCount}</td>
                        <td>{formatMoney(m.acceptedRevenue)}</td>
                        <td>{formatMoney(m.collected)}</td>
                        <td>{formatMoney(m.purchasesCost)}</td>
                        <td>{formatMoney(m.otherExpenses)}</td>
                        <td>{formatMoney(m.margin)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className="panel">
            <h2>Rentabilidad por evento</h2>
            {report.events.length === 0 ? (
              <EmptyState
                title="Sin eventos en este rango"
                description="Prueba ampliar las fechas para ver la rentabilidad por evento."
              />
            ) : (
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data">
                  <thead>
                    <tr>
                      <th>Fecha</th>
                      <th>Evento</th>
                      <th>Cliente</th>
                      <th>Estado</th>
                      <th>Venta</th>
                      <th>Insumos est.</th>
                      <th>Costo real</th>
                      <th>Margen</th>
                      <th>Saldo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.events.map((row) => (
                      <tr key={row.eventId}>
                        <td>{formatDateOnly(row.eventDate)}</td>
                        <td>
                          <Link to={`/eventos/${row.eventId}`}>{row.title}</Link>
                        </td>
                        <td>{row.clientName}</td>
                        <td>
                          <StatusBadge status={row.status} />
                        </td>
                        <td>
                          {formatMoney(row.revenue)}
                          {row.revenueSource === "estimada" ? (
                            <span className="meta"> (est.)</span>
                          ) : null}
                        </td>
                        <td>{formatMoney(row.estimatedFood)}</td>
                        <td>{formatMoney(row.actualCost)}</td>
                        <td>
                          {row.margin == null
                            ? "—"
                            : `${formatMoney(row.margin)}${row.marginPct != null ? ` (${row.marginPct}%)` : ""}`}
                        </td>
                        <td>{formatMoney(row.balance)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <div className="split">
            <section className="panel">
              <h2>Clientes principales</h2>
              {report.topClients.length === 0 ? (
                <p className="meta">Sin clientes en el rango.</p>
              ) : (
                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Cliente</th>
                        <th>Eventos</th>
                        <th>Venta</th>
                        <th>Margen</th>
                        <th>Saldo</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.topClients.slice(0, 12).map((c) => (
                        <tr key={c.clientId}>
                          <td>{c.clientName}</td>
                          <td>{c.eventsCount}</td>
                          <td>{formatMoney(c.acceptedRevenue)}</td>
                          <td>{formatMoney(c.margin)}</td>
                          <td>{formatMoney(c.balance)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="panel">
              <h2>Recetas más usadas</h2>
              {report.topRecipes.length === 0 ? (
                <p className="meta">Sin recetas planificadas en el rango.</p>
              ) : (
                <div className="table-wrap" style={{ marginTop: 12 }}>
                  <table className="data">
                    <thead>
                      <tr>
                        <th>Receta</th>
                        <th>Eventos</th>
                        <th>Porciones</th>
                      </tr>
                    </thead>
                    <tbody>
                      {report.topRecipes.slice(0, 12).map((r) => (
                        <tr key={r.recipeId}>
                          <td>{r.name}</td>
                          <td>{r.eventsCount}</td>
                          <td>{r.totalPortions}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          <section className="panel">
            <h2>Variación de precios de insumos</h2>
            <p className="meta">
              Ingredientes con cambios de precio registrados en el catálogo (del primero al más
              reciente).
            </p>
            {report.priceChanges.length === 0 ? (
              <p className="meta">Todavía no hay ingredientes con al menos dos precios distintos.</p>
            ) : (
              <div className="table-wrap" style={{ marginTop: 12 }}>
                <table className="data">
                  <thead>
                    <tr>
                      <th>Ingrediente</th>
                      <th>Proveedor</th>
                      <th>Anterior</th>
                      <th>Actual</th>
                      <th>Variación</th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.priceChanges.slice(0, 15).map((p) => (
                      <tr key={p.ingredientId}>
                        <td>
                          <Link to={`/ingredientes?editar=${p.ingredientId}`}>
                            {p.name} ({p.unit})
                          </Link>
                        </td>
                        <td>{p.supplierName || "—"}</td>
                        <td>{formatMoney(p.previousPrice)}</td>
                        <td>{formatMoney(p.currentPrice)}</td>
                        <td>
                          {p.delta > 0 ? "+" : ""}
                          {formatMoney(p.delta)} ({p.deltaPct > 0 ? "+" : ""}
                          {p.deltaPct}%)
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
