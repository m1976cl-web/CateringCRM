import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import {
  api,
  formatDate,
  formatMoney,
  type EventSummary,
  type PurchaseOrder,
  type ShoppingList,
  type Supplier,
} from "../api";
import { EmptyState, PageHeader } from "../components/EmptyState";
import { useAuth } from "../components/AuthGate";
import { canEditPrices } from "../../shared/roles";
import { PURCHASE_ORDER_STATUS_LABELS } from "../../shared/procurement";
import { SERVICE_TYPE_LABELS } from "../../shared/types";
import { FLOW_COPY, shoppingPendingLine } from "../../shared/flowUsability";
import {
  buildShoppingShare,
  groupShoppingItems,
  shoppingShareText,
  shoppingWhatsappHref,
  supplierSharePhone,
  type ShoppingShareSheet,
} from "../../shared/shoppingShare";

export function ShoppingPage() {
  const { user } = useAuth();
  const canBuy = canEditPrices(user.role);
  const { eventId: eventIdParam } = useParams();
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [selectedId, setSelectedId] = useState(eventIdParam ?? "");
  const [list, setList] = useState<ShoppingList | null>(null);
  const [menuCount, setMenuCount] = useState(0);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [emptyMenu, setEmptyMenu] = useState(false);
  const [orders, setOrders] = useState<PurchaseOrder[]>([]);
  const [printMode, setPrintMode] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [rows, supplierRows] = await Promise.all([api.listEvents(), api.listSuppliers()]);
        if (!alive) return;
        setEvents(rows);
        setSuppliers(supplierRows);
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
    if (eventIdParam) setSelectedId(eventIdParam);
  }, [eventIdParam]);

  useEffect(() => {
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
  }, [selectedId]);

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

  if (printMode && share) {
    return (
      <ShoppingPrintView
        eventDate={selectedEvent?.eventDate}
        sheet={share}
        onBack={() => setPrintMode(false)}
      />
    );
  }

  return (
    <>
    <div className="shopping-screen">
      <PageHeader
        title="Lista de compras"
        subtitle="Sale del menú del evento, ya escalada a las porciones de cada receta."
        actions={
          <div className="page-actions">
            {list && share ? (
              <>
                <button type="button" className="btn" onClick={() => setPrintMode(true)}>
                  Imprimir
                </button>
                <a
                  className="btn"
                  href={shoppingWhatsappHref(null, shoppingShareText({ title: listTitle, items: list.items }))}
                  target="_blank"
                  rel="noreferrer"
                >
                  WhatsApp lista
                </a>
              </>
            ) : null}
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
          </div>
        }
      />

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
    </div>
    {share ? (
      <div className="shopping-print-only print-page day-sheet shopping-sheet" aria-hidden="true">
        <ShoppingPrintBody eventDate={selectedEvent?.eventDate} sheet={share} />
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
        <button type="button" className="btn primary" onClick={() => window.print()}>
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
