import { useEffect, useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  api,
  formatDate,
  formatDateOnly,
  formatMoney,
  type EventSummary,
  type Ingredient,
  type PurchaseOrder,
  type Recipe,
  type ShoppingList,
  type Supplier,
} from "../api";
import { EmptyState, PageHeader } from "../components/EmptyState";
import { StatusBadge } from "../components/StatusBadge";
import { useAuth } from "../components/AuthGate";
import { useConsolidatedEvents } from "../useConsolidatedEvents";
import { canEditPrices } from "../../shared/roles";
import { PURCHASE_ORDER_STATUS_LABELS } from "../../shared/procurement";
import { SERVICE_TYPE_LABELS } from "../../shared/types";
import { FLOW_COPY, shoppingPendingLine } from "../../shared/flowUsability";
import { buildConsolidatedShopping } from "../../shared/consolidatedOps";
import {
  buildShoppingShare,
  groupShoppingItems,
  shoppingShareText,
  shoppingWhatsappHref,
  shoppingSheetHasItems,
  supplierSharePhone,
  type ShoppingShareSheet,
} from "../../shared/shoppingShare";

type ShoppingScope = "evento" | "consolidado";

export function ShoppingPage() {
  const { user } = useAuth();
  const canBuy = canEditPrices(user.role);
  const { eventId: eventIdParam } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const [scope, setScope] = useState<ShoppingScope>(() =>
    !eventIdParam && searchParams.get("modo") === "consolidado" ? "consolidado" : "evento",
  );
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [selectedId, setSelectedId] = useState(eventIdParam ?? "");
  const [list, setList] = useState<ShoppingList | null>(null);
  const [menuCount, setMenuCount] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [emptyMenu, setEmptyMenu] = useState(false);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [printMode, setPrintMode] = useState(false);
  const [subtractStock, setSubtractStock] = useState(true);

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
        const [rows, supplierRows, recipeRows, ingredientRows] = await Promise.all([
          api.listEvents(),
          api.listSuppliers(),
          api.listRecipes(),
          api.listIngredients(),
        ]);
        if (!alive) return;
        setEvents(rows);
        setSuppliers(supplierRows);
        setRecipes(recipeRows);
        setIngredients(ingredientRows);
        if (!selectedId && rows[0]) setSelectedId(String(rows[0].id));
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : "No se pudieron cargar los eventos de compras.");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (eventIdParam) {
      setSelectedId(eventIdParam);
      setScope("evento");
    }
  }, [eventIdParam]);

  useEffect(() => {
    if (scope !== "evento") return;
    if (!selectedId) {
      setList(null);
      setOrders([]);
      setEmptyMenu(false);
      setMenuCount(0);
      return;
    }
    let alive = true;
    (async () => {
      setBusy(true);
      setList(null);
      setEmptyMenu(false);
      try {
        const detail = await api.getEvent(Number(selectedId));
        if (!alive) return;
        setMenuCount(detail.recipes.length);
        if (detail.recipes.length === 0) {
          setEmptyMenu(true);
          setList(null);
          setOrders(await api.listPurchaseOrders(Number(selectedId)));
          setError("");
          return;
        }
        setEmptyMenu(false);
        const [data, orderRows] = await Promise.all([
          api.getShoppingList(Number(selectedId)),
          api.listPurchaseOrders(Number(selectedId)),
        ]);
        if (alive) {
          setList(data);
          setOrders(orderRows);
          setError("");
        }
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : "No se pudo cargar la lista de compras.");
      } finally {
        if (alive) setBusy(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [selectedId, scope]);

  useEffect(() => {
    if (!list) setPrintMode(false);
  }, [list]);

  const grouped = useMemo(() => (list ? groupShoppingItems(list.items) : []), [list]);

  const remaining = list?.items.filter((i) => !i.purchased).length ?? 0;
  const estimate = useMemo(() => {
    if (!list) return 0;
    return list.items.reduce(
      (sum, item) => sum + (item.unitPrice != null ? item.quantity * item.unitPrice : 0),
      0,
    );
  }, [list]);

  const selectedEvent = events.find((e) => String(e.id) === selectedId);
  const share = useMemo(
    () => (list ? buildShoppingShare({ title: selectedEvent?.title ?? "", items: list.items }) : null),
    [list, selectedEvent],
  );
  const listTitle = selectedEvent?.title ?? "";

  const consolidated = useMemo(
    () =>
      buildConsolidatedShopping({
        events: selectedEvents,
        recipes,
        ingredients,
        subtractStock,
      }),
    [selectedEvents, recipes, ingredients, subtractStock],
  );
  const consolidatedTitle = useMemo(() => {
    const countLabel =
      selectedEvents.length === 1 ? "1 evento" : `${selectedEvents.length} eventos`;
    return `Del ${formatDateOnly(`${startDate}T12:00:00`)} al ${formatDateOnly(`${endDate}T12:00:00`)} (${countLabel})`;
  }, [startDate, endDate, selectedEvents.length]);
  const consolidatedShare = useMemo(
    () =>
      selectedEvents.length > 0 && consolidated.items.length > 0
        ? buildShoppingShare({ title: consolidatedTitle, items: consolidated.shareItems })
        : null,
    [selectedEvents.length, consolidated.items.length, consolidated.shareItems, consolidatedTitle],
  );
  const consolidatedGrouped = useMemo(
    () => groupShoppingItems(consolidated.items),
    [consolidated.items],
  );
  // Sin ítems no hay nada que enviar ni imprimir: se ocultan WhatsApp e Imprimir.
  const activeShare = useMemo(() => {
    const candidate = scope === "consolidado" ? consolidatedShare : share;
    return shoppingSheetHasItems(candidate) ? candidate : null;
  }, [scope, consolidatedShare, share]);
  const activeWhatsappHref = useMemo(() => {
    if (scope === "consolidado") {
      if (!consolidatedShare || consolidated.shareItems.length === 0) return null;
      return shoppingWhatsappHref(
        null,
        shoppingShareText({ title: consolidatedTitle, items: consolidated.shareItems }),
      );
    }
    if (!list || !share) return null;
    return shoppingWhatsappHref(null, shoppingShareText({ title: listTitle, items: list.items }));
  }, [scope, consolidatedShare, consolidated.shareItems, consolidatedTitle, list, share, listTitle]);

  function switchScope(next: ShoppingScope) {
    setScope(next);
    setPrintMode(false);
    setSearchParams(
      (prev) => {
        const params = new URLSearchParams(prev);
        if (next === "consolidado") params.set("modo", "consolidado");
        else params.delete("modo");
        return params;
      },
      { replace: true },
    );
  }

  const serviceSummary = useMemo(() => {
    if (!selectedEvent) return "";
    return selectedEvent.services.map((s) => SERVICE_TYPE_LABELS[s]).join(", ");
  }, [selectedEvent]);

  async function regenerate() {
    if (!selectedId) return;
    setBusy(true);
    try {
      const detail = await api.getEvent(Number(selectedId));
      setMenuCount(detail.recipes.length);
      if (detail.recipes.length === 0) {
        setEmptyMenu(true);
        setList(null);
        setError("");
        return;
      }
      setEmptyMenu(false);
      const [data, orderRows] = await Promise.all([
        api.getShoppingList(Number(selectedId), true),
        api.listPurchaseOrders(Number(selectedId)),
      ]);
      setList(data);
      setOrders(orderRows);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo regenerar la lista desde el menú.");
    } finally {
      setBusy(false);
    }
  }

  async function toggleItem(id: number, purchased: boolean) {
    if (!selectedId || !list) return;
    const nextItems = list.items.map((i) => (i.id === id ? { ...i, purchased } : i));
    setList({ ...list, items: nextItems });
    try {
      const updated = await api.updateShoppingList(Number(selectedId), {
        items: [{ id, purchased }],
      });
      setList(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo marcar el ítem.");
    }
  }

  async function markAllDone() {
    if (!selectedId || !list) return;
    setBusy(true);
    try {
      const updated = await api.updateShoppingList(Number(selectedId), {
        items: list.items.map((i) => ({ id: i.id, purchased: true })),
        status: "comprado",
      });
      setList(updated);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo marcar todo como comprado.");
    } finally {
      setBusy(false);
    }
  }

  async function createOrders() {
    if (!selectedId) return;
    setBusy(true);
    try {
      await api.createPurchaseOrders(Number(selectedId));
      setOrders(await api.listPurchaseOrders(Number(selectedId)));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo crear la orden con lo pendiente.");
    } finally {
      setBusy(false);
    }
  }

  async function receiveOrder(order: PurchaseOrder, form: HTMLFormElement) {
    const data = new FormData(form);
    setBusy(true);
    try {
      await api.receivePurchaseOrder(order.id, {
        invoiceNumber: String(data.get("invoiceNumber") ?? ""),
        invoiceTotal: String(data.get("invoiceTotal") ?? "") === "" ? null : Number(data.get("invoiceTotal")),
        items: order.items.map((item) => ({
          id: item.id,
          receivedQty: Number(data.get(`qty-${item.id}`) ?? item.quantity),
        })),
      });
      const [dataList, orderRows] = await Promise.all([
        api.getShoppingList(Number(selectedId)),
        api.listPurchaseOrders(Number(selectedId)),
      ]);
      setList(dataList);
      setOrders(orderRows);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo recibir la orden en bodega.");
    } finally {
      setBusy(false);
    }
  }

  async function cancelOrder(id: number) {
    setBusy(true);
    try {
      await api.cancelPurchaseOrder(id);
      setOrders(await api.listPurchaseOrders(Number(selectedId)));
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo anular la orden.");
    } finally {
      setBusy(false);
    }
  }

  const orderTotal = (order: PurchaseOrder) =>
    order.items.reduce((sum, item) => sum + item.quantity * item.unitPrice, 0);

  if (printMode && activeShare) {
    return (
      <ShoppingPrintView
        eventDate={scope === "evento" ? selectedEvent?.eventDate : null}
        sheet={activeShare}
        onBack={() => setPrintMode(false)}
      />
    );
  }

  return (
    <>
    <div className="shopping-screen">
      <PageHeader
        title="Lista de compras"
        subtitle={
          scope === "consolidado"
            ? "Suma insumos de varios eventos en un rango y descuenta bodega una sola vez."
            : "Sale del menú del evento, ya escalada a las porciones de cada receta."
        }
        actions={
          <div className="page-actions">
            {activeShare ? (
              <>
                <button type="button" className="btn" onClick={() => setPrintMode(true)}>
                  Imprimir
                </button>
                {activeWhatsappHref ? (
                  <a
                    className="btn"
                    href={activeWhatsappHref}
                    target="_blank"
                    rel="noreferrer"
                  >
                    WhatsApp lista
                  </a>
                ) : null}
              </>
            ) : null}
            {scope === "consolidado" ? (
              <Link
                className="btn"
                to={`/produccion-semanal?desde=${encodeURIComponent(startDate)}&hasta=${encodeURIComponent(endDate)}`}
              >
                Producción semanal
              </Link>
            ) : (
              <>
                <button
                  type="button"
                  className="btn"
                  disabled={!selectedId || busy || emptyMenu}
                  onClick={() => void regenerate()}
                >
                  Regenerar desde el menú
                </button>
                {canBuy ? (
                  <button
                    type="button"
                    className="btn primary"
                    disabled={!selectedId || busy || !list || remaining === 0}
                    onClick={() => void createOrders()}
                  >
                    Crear orden con lo pendiente
                  </button>
                ) : null}
                {canBuy ? (
                  <button
                    type="button"
                    className="btn"
                    disabled={!list || busy}
                    onClick={() => void markAllDone()}
                  >
                    Marcar todo como comprado
                  </button>
                ) : null}
              </>
            )}
          </div>
        }
      />

      <div className="chips" style={{ marginBottom: 16 }}>
        <button
          type="button"
          className={`chip ${scope === "evento" ? "on" : ""}`}
          onClick={() => switchScope("evento")}
        >
          Por evento
        </button>
        <button
          type="button"
          className={`chip ${scope === "consolidado" ? "on" : ""}`}
          onClick={() => switchScope("consolidado")}
        >
          Consolidada por fechas
        </button>
      </div>

      {scope === "consolidado" ? (
        <>
          <section className="panel" style={{ marginBottom: 16 }}>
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
            <div className="stack" style={{ gap: 8, marginTop: 12 }}>
              <label className="inline-row" style={{ alignItems: "center" }}>
                <input
                  type="checkbox"
                  checked={subtractStock}
                  onChange={(e) => setSubtractStock(e.target.checked)}
                />
                Descontar stock actual en bodega (una sola vez sobre el total)
              </label>
              <label className="inline-row" style={{ alignItems: "center" }}>
                <input
                  type="checkbox"
                  checked={includeDrafts}
                  onChange={(e) => setIncludeDrafts(e.target.checked)}
                />
                Incluir eventos en borrador
              </label>
            </div>
            {rangeEvents.length > 0 ? (
              <div style={{ marginTop: 14 }}>
                <strong style={{ display: "block", marginBottom: 6 }}>
                  Eventos en el rango ({selectedEvents.length}/{rangeEvents.length} incluidos)
                </strong>
                <div className="stack" style={{ gap: 6 }}>
                  {rangeEvents.map((ev) => (
                    <label
                      key={ev.id}
                      className="inline-row"
                      style={{ justifyContent: "space-between", gap: 8 }}
                    >
                      <span className="inline-row" style={{ alignItems: "center" }}>
                        <input
                          type="checkbox"
                          checked={!excludedIds.has(ev.id)}
                          onChange={(e) => toggleEvent(ev.id, e.target.checked)}
                        />
                        <span>
                          <Link to={`/eventos/${ev.id}`}>{ev.title}</Link> · {ev.clientName} ·{" "}
                          {formatDate(ev.eventDate)}
                        </span>
                      </span>
                      <StatusBadge status={ev.status} />
                    </label>
                  ))}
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
            <div className="loading">Cargando menús y stock…</div>
          ) : selectedEvents.length === 0 ? (
            <EmptyState
              title="Sin eventos seleccionados"
              description="Ajusta las fechas o marca al menos un evento del rango."
              actionTo="/eventos"
              actionLabel="Ir a eventos"
            />
          ) : consolidated.items.length === 0 ? (
            <EmptyState
              title="Sin insumos para comprar"
              description="Los eventos seleccionados no tienen recetas con ingredientes."
              actionTo="/eventos"
              actionLabel="Revisar eventos"
            />
          ) : (
            <div className="stack">
              <div className="stat-grid">
                <div className="stat">
                  <strong>{selectedEvents.length}</strong>
                  <span>Eventos</span>
                </div>
                <div className="stat">
                  <strong>{consolidated.shareItems.length}</strong>
                  <span>Ítems por comprar</span>
                </div>
                <div className="stat">
                  <strong>{consolidated.coveredCount}</strong>
                  <span>Cubiertos por bodega</span>
                </div>
                {canBuy ? (
                  <div className="stat">
                    <strong>{consolidated.netEstimate > 0 ? formatMoney(consolidated.netEstimate) : "—"}</strong>
                    <span>Estimado neto</span>
                  </div>
                ) : null}
              </div>

              {consolidatedGrouped.map((group) => {
                const groupShareItems = consolidated.shareItems.filter(
                  (item) => (item.supplierId ?? null) === group.supplierId,
                );
                const text = shoppingShareText(
                  { title: consolidatedTitle, items: consolidated.shareItems },
                  { supplierId: group.supplierId },
                );
                const phone = supplierSharePhone(suppliers, group.supplierId);
                const wa = shoppingWhatsappHref(phone, text);
                return (
                  <section key={group.supplierId ?? "none"} className="panel">
                    <div className="page-header" style={{ marginBottom: 8 }}>
                      <h2 style={{ margin: 0 }}>{group.name}</h2>
                      {groupShareItems.length > 0 ? (
                        <a
                          className="btn"
                          href={wa}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={
                            phone
                              ? `Enviar por WhatsApp a ${group.name}`
                              : `Enviar por WhatsApp la parte de ${group.name}`
                          }
                        >
                          WhatsApp
                        </a>
                      ) : null}
                    </div>
                    <div className="stack" style={{ gap: 10 }}>
                      {group.items.map((item) => (
                        <div key={item.ingredientId} className="check-row" style={{ alignItems: "flex-start" }}>
                          <div style={{ flex: 1 }}>
                            <div>
                              <strong>
                                {item.toBuyQty > 0 ? `${item.toBuyQty} ${item.unit}` : "0 (en bodega)"}
                              </strong>{" "}
                              {item.name}
                              {canBuy && item.estimatedCost != null && item.toBuyQty > 0 ? (
                                <span className="meta"> · ~{formatMoney(item.estimatedCost)}</span>
                              ) : null}
                              {item.toBuyQty <= 0 ? (
                                <span className="badge tone-good" style={{ marginLeft: 8 }}>
                                  Cubierto por bodega
                                </span>
                              ) : null}
                            </div>
                            <div className="meta">
                              Necesidad total: {item.totalNeed} {item.unit}
                              {subtractStock && item.coveredByStock > 0
                                ? ` · bodega cubre ${item.coveredByStock} ${item.unit}`
                                : ""}
                              {item.events.length > 0
                                ? ` · ${item.events.map((ev) => `${ev.eventTitle}: ${ev.quantity} ${ev.unit}`).join(" / ")}`
                                : ""}
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </section>
                );
              })}
            </div>
          )}
        </>
      ) : (
        <>

      <div className="panel" style={{ marginBottom: 16 }}>
        <FormSelect events={events} selectedId={selectedId} onChange={setSelectedId} />
        {selectedEvent ? (
          <div style={{ marginTop: 10 }}>
            <p className="meta" style={{ margin: 0 }}>
              <Link to={`/eventos/${selectedEvent.id}`}>{selectedEvent.title}</Link>
              {" · "}
              {formatDate(selectedEvent.eventDate)} · {selectedEvent.attendees} personas
              {serviceSummary ? ` · ${serviceSummary}` : ""}
              {menuCount ? ` · ${menuCount} receta(s) en menú` : ""}
            </p>
            <p className="meta" style={{ marginTop: 6 }}>
              Si cambias el menú, pulsa <strong>Regenerar desde el menú</strong>.
              {!canBuy ? ` ${FLOW_COPY.kitchenBuy}` : ""}
            </p>
          </div>
        ) : null}
      </div>

      {error ? <div className="error-box">{error}</div> : null}
      {(loading || busy) && !list && !emptyMenu ? <div className="loading">Cargando lista…</div> : null}
      {busy && list ? <p className="meta">Actualizando la lista…</p> : null}

      {!loading && !selectedId ? (
        <EmptyState
          title="Elige un evento"
          description="O crea un evento, planifica el menú por servicio y genera la lista."
          actionTo="/eventos/nuevo"
          actionLabel="Nuevo evento"
        />
      ) : null}

      {!loading && emptyMenu && selectedId ? (
        <EmptyState
          title="Este evento aún no tiene menú"
          description="Agrega recetas por servicio (desayuno, almuerzo…) y vuelve a generar la lista de compras."
          actionTo={`/eventos/${selectedId}`}
          actionLabel="Planificar menú"
        />
      ) : null}

      {list && !emptyMenu ? (
        list.items.length === 0 ? (
          <EmptyState
            title="Lista vacía"
            description="Las recetas del menú no tienen ingredientes. Complétalas en Recetas y regenera."
            actionTo="/recetas"
            actionLabel="Ir a recetas"
          />
        ) : (
          <div className="stack">
            <p className="meta">
              Agrupado por proveedor · {list.items.length} ítem(s) · {shoppingPendingLine(list.items.length, remaining)}
              {estimate > 0 ? ` · estimado ${formatMoney(estimate)}` : ""} · generada{" "}
              {formatDate(list.generatedAt)}
            </p>
            {grouped.map((group) => {
              const text = shoppingShareText(
                { title: listTitle, items: list.items },
                { supplierId: group.supplierId },
              );
              const phone = supplierSharePhone(suppliers, group.supplierId);
              const wa = shoppingWhatsappHref(phone, text);
              return (
              <section key={group.supplierId ?? "none"} className="panel">
                <div className="page-header" style={{ marginBottom: 8 }}>
                  <h2 style={{ margin: 0 }}>{group.name}</h2>
                  <a
                    className="btn"
                    href={wa}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={
                      phone
                        ? `Enviar por WhatsApp a ${group.name}`
                        : `Enviar por WhatsApp la parte de ${group.name}`
                    }
                  >
                    WhatsApp
                  </a>
                </div>
                {group.items.map((item) => (
                  <label
                    key={item.id}
                    className={`check-row ${item.purchased ? "done" : ""}`}
                  >
                    <input
                      type="checkbox"
                      checked={item.purchased}
                      disabled={!canBuy}
                      onChange={(e) => void toggleItem(item.id, e.target.checked)}
                    />
                    <span>
                      <strong>
                        {item.quantity} {item.unit}
                      </strong>{" "}
                      {item.name}
                      {item.unitPrice != null ? (
                        <span className="meta">
                          {" "}
                          · ~{formatMoney(item.quantity * item.unitPrice)}
                        </span>
                      ) : null}
                    </span>
                  </label>
                ))}
              </section>
              );
            })}
            <p className="meta">
              Si vas a recibir una orden, no marques esos ítems a mano: la recepción los marca y suma la bodega.
            </p>
            <p className="meta">
              <Link to={`/eventos/${selectedId}`}>← Volver al evento</Link>
              {" · "}
              <Link to="/recetas">Editar recetas</Link>
            </p>
          </div>
        )
      ) : null}

      {selectedId && !loading ? (
        <section className="panel" style={{ marginTop: 16 }}>
          <h2>Órdenes al proveedor</h2>
          <p className="meta">
            Una orden por proveedor con lo que aún no está comprado. Al recibirla puedes anotar el número de factura.
          </p>
          {orders.length === 0 ? (
            <p className="meta">
              Todavía no hay órdenes. Con ítems pendientes, usa <strong>Crear orden con lo pendiente</strong>.
            </p>
          ) : (
            orders.map((order) => (
              <article key={order.id} style={{ marginTop: 16 }}>
                <div className="page-header" style={{ marginBottom: 8 }}>
                  <h3 style={{ margin: 0 }}>
                    {order.supplierName ?? "Sin proveedor"} · {PURCHASE_ORDER_STATUS_LABELS[order.status]}
                  </h3>
                  <span className="meta">{formatMoney(order.invoiceTotal ?? orderTotal(order))}</span>
                </div>
                <ul className="checklist">
                  {order.items.map((item) => (
                    <li key={item.id}>
                      {item.quantity} {item.unit} {item.name}
                      {item.receivedQty > 0 ? ` · recibido ${item.receivedQty}` : ""}
                      {item.unitPrice > 0 ? ` · ${formatMoney(item.quantity * item.unitPrice)}` : ""}
                    </li>
                  ))}
                </ul>
                {order.invoiceNumber ? <p className="meta">Factura {order.invoiceNumber}</p> : null}
                {canBuy && (order.status === "enviada" || order.status === "borrador") ? (
                  <form
                    className="form-grid"
                    onSubmit={(e) => {
                      e.preventDefault();
                      void receiveOrder(order, e.currentTarget);
                    }}
                  >
                    {order.items.map((item) => (
                      <label key={item.id} className="field">
                        <span className="field-label">
                          Recibir {item.name} ({item.unit})
                        </span>
                        <input
                          name={`qty-${item.id}`}
                          type="number"
                          min={item.receivedQty}
                          step="0.001"
                          defaultValue={item.quantity}
                        />
                      </label>
                    ))}
                    <div className="grid-2">
                      <label className="field">
                        <span className="field-label">Nº factura</span>
                        <input name="invoiceNumber" defaultValue={order.invoiceNumber ?? ""} />
                      </label>
                      <label className="field">
                        <span className="field-label">Total factura</span>
                        <input name="invoiceTotal" type="number" min={0} step="1" />
                      </label>
                    </div>
                    <div className="page-actions">
                      <button className="btn primary" type="submit" disabled={busy}>
                        Recibir en bodega
                      </button>
                      <button
                        className="btn"
                        type="button"
                        disabled={busy}
                        onClick={() => void cancelOrder(order.id)}
                      >
                        Anular orden
                      </button>
                    </div>
                  </form>
                ) : null}
              </article>
            ))
          )}
        </section>
      ) : null}
        </>
      )}
    </div>
    {activeShare ? (
      <div className="shopping-print-only print-page day-sheet shopping-sheet" aria-hidden="true">
        <ShoppingPrintBody
          eventDate={scope === "evento" ? selectedEvent?.eventDate : null}
          sheet={activeShare}
        />
      </div>
    ) : null}
    </>
  );
}

function ShoppingPrintView({
  eventDate,
  sheet,
  onBack,
}: {
  eventDate?: string | null;
  sheet: ShoppingShareSheet;
  onBack: () => void;
}) {
  return (
    <div className="print-page day-sheet shopping-sheet">
      <div className="print-actions">
        <button
          type="button"
          className="btn primary"
          onClick={() => window.print()}
          disabled={sheet.empty}
          title={sheet.empty ? "La lista no tiene ítems que imprimir." : undefined}
        >
          Imprimir
        </button>
        <button type="button" className="btn" onClick={onBack}>
          Volver a la lista
        </button>
      </div>
      <ShoppingPrintBody eventDate={eventDate} sheet={sheet} />
    </div>
  );
}

function ShoppingPrintBody({
  eventDate,
  sheet,
}: {
  eventDate?: string | null;
  sheet: ShoppingShareSheet;
}) {
  return (
    <>
      <header className="day-sheet-head">
        <p className="day-sheet-kicker">Lista de compras</p>
        <h1>{sheet.title}</h1>
        {eventDate ? <p className="day-sheet-date">{formatDate(eventDate)}</p> : null}
        <p className="day-sheet-lead">Agrupada por proveedor. Sin precios.</p>
      </header>
      {sheet.empty ? (
        <p className="day-sheet-note">{sheet.emptyLabel}</p>
      ) : (
        sheet.groups.map((group) => (
          <section key={group.supplierId ?? "none"} className="day-sheet-block">
            <h2>{group.name}</h2>
            <table className="data">
              <thead>
                <tr>
                  <th>Ítem</th>
                  <th>Cantidad</th>
                  <th>Unidad</th>
                </tr>
              </thead>
              <tbody>
                {group.lines.map((line, index) => (
                  <tr key={`${line.name}-${line.unit}-${index}`}>
                    <td>{line.name}</td>
                    <td>{line.quantityLabel}</td>
                    <td>{line.unit}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        ))
      )}
    </>
  );
}

function FormSelect({
  events,
  selectedId,
  onChange,
}: {
  events: EventSummary[];
  selectedId: string;
  onChange: (v: string) => void;
}) {
  return (
    <label className="field">
      <span className="field-label">Evento</span>
      <select value={selectedId} onChange={(e) => onChange(e.target.value)}>
        <option value="">{events.length === 0 ? "Sin eventos" : "Elige un evento…"}</option>
        {events.map((ev) => (
          <option key={ev.id} value={ev.id}>
            {ev.title} — {formatDate(ev.eventDate)}
          </option>
        ))}
      </select>
    </label>
  );
}
