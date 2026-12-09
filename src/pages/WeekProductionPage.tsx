import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, formatDate, formatDateOnly, type EventSummary, type Recipe } from "../api";
import { EmptyState, PageHeader } from "../components/EmptyState";
import { StatusBadge } from "../components/StatusBadge";
import { useConsolidatedEvents } from "../useConsolidatedEvents";
import { buildConsolidatedProduction } from "../../shared/consolidatedOps";

export function WeekProductionPage() {
  const [searchParams] = useSearchParams();
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const {
    startDate,
    setStartDate,
    endDate,
    setEndDate,
    includeDrafts,
    setIncludeDrafts,
    rangeEvents,
    selectedEvents,
    excludedIds,
    toggleEvent,
    loadingDetails,
    detailError,
  } = useConsolidatedEvents(events, {
    start: searchParams.get("desde"),
    end: searchParams.get("hasta"),
  });

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [eventRows, recipeRows] = await Promise.all([api.listEvents(), api.listRecipes()]);
        if (!alive) return;
        setEvents(eventRows);
        setRecipes(recipeRows);
        setError("");
      } catch (err) {
        if (alive) {
          setError(err instanceof Error ? err.message : "No se pudo cargar la producción.");
        }
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const production = useMemo(
    () =>
      buildConsolidatedProduction({
        events: selectedEvents,
        recipes,
      }),
    [selectedEvents, recipes],
  );

  const rangeLabel = `Del ${formatDateOnly(`${startDate}T12:00:00`)} al ${formatDateOnly(`${endDate}T12:00:00`)}`;

  return (
    <div>
      <PageHeader
        title="Producción consolidada"
        subtitle={`${rangeLabel} · Mise en place agrupada para cocina, sin precios.`}
        actions={
          <div className="page-actions">
            <button
              type="button"
              className="btn primary"
              disabled={production.dishes.length === 0}
              onClick={() => window.print()}
            >
              Imprimir hoja de cocina
            </button>
            <Link
              className="btn"
              to={`/compras?modo=consolidado&desde=${encodeURIComponent(startDate)}&hasta=${encodeURIComponent(endDate)}`}
            >
              Compras del rango
            </Link>
          </div>
        }
      />

      <section className="panel no-print" style={{ marginBottom: 16 }}>
        <div className="grid-2">
          <label className="field">
            <span className="field-label">Desde</span>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
          </label>
          <label className="field">
            <span className="field-label">Hasta</span>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
          </label>
        </div>

        <label className="inline-row" style={{ marginTop: 10, alignItems: "center" }}>
          <input
            type="checkbox"
            checked={includeDrafts}
            onChange={(e) => setIncludeDrafts(e.target.checked)}
          />
          Incluir eventos en borrador
        </label>

        {rangeEvents.length > 0 ? (
          <div style={{ marginTop: 14 }}>
            <strong style={{ display: "block", marginBottom: 6 }}>
              Eventos en el rango ({selectedEvents.length}/{rangeEvents.length} incluidos)
            </strong>
            <div className="stack" style={{ gap: 6 }}>
              {rangeEvents.map((ev) => {
                const checked = !excludedIds.has(ev.id);
                return (
                  <label
                    key={ev.id}
                    className="inline-row"
                    style={{ justifyContent: "space-between", gap: 8 }}
                  >
                    <span className="inline-row" style={{ alignItems: "center" }}>
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={(e) => toggleEvent(ev.id, e.target.checked)}
                      />
                      <span>
                        <Link to={`/eventos/${ev.id}`}>{ev.title}</Link> · {ev.clientName} ·{" "}
                        {formatDate(ev.eventDate)} · {ev.attendees} personas
                      </span>
                    </span>
                    <StatusBadge status={ev.status} />
                  </label>
                );
              })}
            </div>
          </div>
        ) : !loading ? (
          <p className="meta" style={{ marginTop: 12 }}>
            No hay eventos activos en este rango de fechas.
          </p>
        ) : null}
      </section>

      {error || detailError ? <div className="error-box">{error || detailError}</div> : null}
      {loading || loadingDetails ? (
        <div className="loading">Cargando menús y recetas…</div>
      ) : selectedEvents.length === 0 ? (
        <EmptyState
          title="Sin eventos seleccionados"
          description="Elige un rango de fechas o marca al menos un evento para consolidar la producción."
          actionTo="/eventos"
          actionLabel="Ver eventos"
        />
      ) : production.dishes.length === 0 ? (
        <EmptyState
          title="Los eventos elegidos aún no tienen menú"
          description="Agrega recetas a cada evento para calcular las preparaciones y cantidades."
          actionTo="/eventos"
          actionLabel="Ir a eventos"
        />
      ) : (
        <div className="stack">
          <div className="stat-grid">
            <div className="stat">
              <strong>{selectedEvents.length}</strong>
              <span>Eventos</span>
            </div>
            <div className="stat">
              <strong>{production.dishes.length}</strong>
              <span>Preparaciones</span>
            </div>
            <div className="stat">
              <strong>{production.totalPortions}</strong>
              <span>Porciones totales</span>
            </div>
          </div>

          {production.dietaryAlerts.length > 0 ? (
            <section className="panel banner-danger">
              <h2 style={{ marginTop: 0 }}>Alertas de dietas y alergias</h2>
              <ul style={{ margin: "8px 0 0", paddingLeft: 18 }}>
                {production.dietaryAlerts.map((alert) => (
                  <li key={alert.eventId} style={{ marginBottom: 4 }}>
                    <strong>{alert.eventTitle}</strong> ({formatDate(alert.eventDate)}):{" "}
                    {[...alert.dietaryLabels, alert.dietaryNotes].filter(Boolean).join(" · ")}
                  </li>
                ))}
              </ul>
            </section>
          ) : null}

          <section className="panel">
            <h2>Preparaciones por receta</h2>
            <div className="stack" style={{ gap: 16, marginTop: 12 }}>
              {production.dishes.map((dish) => (
                <article key={dish.recipeId} className="prod-recipe">
                  <h3>
                    {dish.name}{" "}
                    <span className="meta">
                      · {dish.totalPortions}{" "}
                      {dish.totalPortions === 1 ? "porción" : "porciones"} en total
                    </span>
                  </h3>
                  <ul className="meta" style={{ margin: "4px 0 8px", paddingLeft: 18 }}>
                    {dish.allocations.map((alloc, idx) => (
                      <li key={`${alloc.eventId}-${alloc.serviceType}-${idx}`}>
                        {alloc.eventTitle} ({formatDate(alloc.eventDate)}) · {alloc.serviceLabel}:{" "}
                        <strong>{alloc.portions}</strong>
                        {alloc.conflicts.length > 0
                          ? ` — Ojo alergia: ${alloc.conflicts.join(", ")}`
                          : ""}
                      </li>
                    ))}
                  </ul>
                  {dish.allergenLabels.length > 0 ? (
                    <p className="meta" style={{ margin: "0 0 6px" }}>
                      Contiene: {dish.allergenLabels.join(", ")}
                    </p>
                  ) : null}
                  {dish.missingRecipe ? (
                    <p className="meta">Esta receta ya no está en el catálogo.</p>
                  ) : dish.lines.length > 0 ? (
                    <ul className="mise-list">
                      {dish.lines.map((line) => (
                        <li key={`${line.name}-${line.unit}`}>
                          <strong>
                            {line.quantity} {line.unit}
                          </strong>{" "}
                          {line.name}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="meta">Sin ingredientes en la receta.</p>
                  )}
                  {dish.instructions ? (
                    <p className="prod-instructions">{dish.instructions}</p>
                  ) : null}
                </article>
              ))}
            </div>
          </section>

          <section className="panel">
            <h2>Total de ingredientes (mise en place)</h2>
            <p className="meta">Suma total de todas las preparaciones seleccionadas.</p>
            <div className="table-wrap" style={{ marginTop: 12 }}>
              <table className="data">
                <thead>
                  <tr>
                    <th>Ingrediente</th>
                    <th>Cantidad</th>
                    <th>Unidad</th>
                  </tr>
                </thead>
                <tbody>
                  {production.totalIngredients.map((line) => (
                    <tr key={`${line.name}-${line.unit}`}>
                      <td>{line.name}</td>
                      <td>{line.quantity}</td>
                      <td>{line.unit}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
