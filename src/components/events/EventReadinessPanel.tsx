import { Link } from "react-router-dom";
import { formatMoney, type PurchaseOrder, type QuoteSummary } from "../../api";
import { QuoteBadge } from "../StatusBadge";
import { shoppingStatusLabel, type ShoppingReadiness } from "../../../shared/eventReadiness";
import { isOpenPurchaseStatus, type EventOperatingResult } from "../../../shared/procurement";
import type { PackingItem } from "../../../shared/ops";

export function EventReadinessPanel({
  eventId,
  menuCount,
  servicesCount,
  shoppingState,
  eventQuotes,
  latestQuote,
  latestQuoteDeposit,
  quoteMoneyTotals,
  packingItems,
  stockConsumed,
  readyHref,
  operating,
  purchaseOrders,
}: {
  eventId: number;
  menuCount: number;
  servicesCount: number;
  shoppingState: ShoppingReadiness;
  eventQuotes: QuoteSummary[];
  latestQuote: QuoteSummary | null;
  latestQuoteDeposit: number;
  quoteMoneyTotals: { billed: number; paid: number; balance: number };
  packingItems: PackingItem[];
  stockConsumed: boolean;
  readyHref: string;
  operating: EventOperatingResult;
  purchaseOrders: PurchaseOrder[];
}) {
  return (
    <>
      <section className="panel" style={{ marginBottom: 16 }}>
        <h2 style={{ marginTop: 0 }}>Listo para el día</h2>
        <ul className="ops-checklist">
          <li>
            <span>
              <strong>Hoja del día</strong>
              <span className="meta"> Fecha, menú, alergias, packing y personal</span>
            </span>
            <Link className="btn" to={`/eventos/${eventId}/hoja`}>
              Hoja del día
            </Link>
          </li>
          <li>
            <span>
              <strong>Menú</strong>
              <span className="meta">
                {" "}
                {menuCount
                  ? `${menuCount} receta(s) en ${servicesCount} servicio(s)`
                  : "Falta armar el menú"}
              </span>
            </span>
            <span className={`badge ${menuCount ? "tone-good" : "tone-warn"}`}>
              {menuCount ? "Listo" : "Pendiente"}
            </span>
          </li>
          <li>
            <span>
              <strong>Compras</strong>
              <span className="meta"> {shoppingStatusLabel(shoppingState, menuCount)}</span>
            </span>
            {menuCount ? (
              <span className="page-actions">
                <span className={`badge ${shoppingState === "done" ? "tone-good" : "tone-warn"}`}>
                  {shoppingState === "done" ? "Listo" : "Pendiente"}
                </span>
                <Link className="btn" to={`/compras/${eventId}`}>
                  Ver compras
                </Link>
              </span>
            ) : (
              <span className="badge tone-neutral">—</span>
            )}
          </li>
          <li>
            <span>
              <strong>Cotización</strong>
              <span className="meta">
                {" "}
                {eventQuotes.length
                  ? `${eventQuotes.length} guardada(s)${
                      latestQuote?.status === "aceptada"
                        ? " · aceptada"
                        : latestQuoteDeposit > 0
                          ? ` · pagado ${formatMoney(latestQuoteDeposit)}`
                          : ""
                    }`
                  : "Aún no hay propuesta"}
              </span>
            </span>
            {latestQuote ? (
              <span className="page-actions">
                <QuoteBadge status={latestQuote.status} />
                <Link className="btn" to={`/cotizaciones?cotizacion=${latestQuote.id}`}>
                  Abrir cotización
                </Link>
              </span>
            ) : (
              <Link className="btn" to={`/cotizaciones?eventId=${eventId}`}>
                Cotizar
              </Link>
            )}
          </li>
          <li>
            <span>
              <strong>Pagos</strong>
              <span className="meta">
                {" "}
                {quoteMoneyTotals.billed > 0
                  ? `Pagado ${formatMoney(quoteMoneyTotals.paid)} · saldo ${formatMoney(quoteMoneyTotals.balance)}`
                  : "Se calcula sobre cotizaciones aceptadas"}
              </span>
            </span>
            <span
              className={`badge ${
                quoteMoneyTotals.billed <= 0
                  ? "tone-neutral"
                  : quoteMoneyTotals.balance <= 0
                    ? "tone-good"
                    : "tone-warn"
              }`}
            >
              {quoteMoneyTotals.billed <= 0
                ? "—"
                : quoteMoneyTotals.balance <= 0
                  ? "Saldado"
                  : formatMoney(quoteMoneyTotals.balance)}
            </span>
          </li>
          <li>
            <span>
              <strong>Packing</strong>
              <span className="meta">
                {" "}
                {packingItems.filter((p) => p.packed).length}/{packingItems.length} listos
              </span>
            </span>
            <span
              className={`badge ${
                packingItems.length && packingItems.every((p) => p.packed)
                  ? "tone-good"
                  : "tone-warn"
              }`}
            >
              {packingItems.length && packingItems.every((p) => p.packed) ? "Listo" : "Pendiente"}
            </span>
          </li>
          <li>
            <span>
              <strong>Producción</strong>
              <span className="meta"> Ingredientes de cada receta</span>
            </span>
            {menuCount ? (
              <Link className="btn" to={`/eventos/${eventId}/produccion`}>
                Abrir hoja
              </Link>
            ) : (
              <span className="badge tone-neutral">—</span>
            )}
          </li>
          <li>
            <span>
              <strong>Stock del menú</strong>
              <span className="meta">
                {" "}
                {stockConsumed
                  ? "Ya se descontó al marcar realizado"
                  : "Se descuenta una sola vez al pasar a realizado"}
              </span>
            </span>
            <span className={`badge ${stockConsumed ? "tone-good" : "tone-neutral"}`}>
              {stockConsumed ? "Descontado" : "Pendiente"}
            </span>
          </li>
          <li>
            <span>
              <strong>Aviso al cliente</strong>
              <span className="meta"> Fecha, lugar y saldo</span>
            </span>
            <a className="btn" href={readyHref} target="_blank" rel="noreferrer">
              WhatsApp
            </a>
          </li>
        </ul>
      </section>

      <section className="panel" style={{ marginBottom: 16 }}>
        <h2 style={{ marginTop: 0 }}>Resultado del evento</h2>
        <div className="stat-grid">
          <div className="stat">
            <strong>{operating.revenue > 0 ? formatMoney(operating.revenue) : "—"}</strong>
            <span>
              {operating.revenueSource === "aceptada"
                ? "Venta aceptada"
                : operating.revenueSource === "estimada"
                  ? "Venta estimada"
                  : "Sin venta"}
            </span>
          </div>
          <div className="stat">
            <strong>{formatMoney(operating.estimatedFood)}</strong>
            <span>Ingredientes estimados</span>
          </div>
          <div className="stat">
            <strong>{formatMoney(operating.actualFood)}</strong>
            <span>Compras recibidas</span>
          </div>
          <div className="stat">
            <strong>{formatMoney(operating.otherCosts)}</strong>
            <span>Otros gastos</span>
          </div>
          <div className="stat">
            <strong>{operating.margin == null ? "—" : formatMoney(operating.margin)}</strong>
            <span>
              Margen{operating.marginPct != null ? ` ${operating.marginPct}%` : ""}
            </span>
          </div>
        </div>
        <p className="meta">
          El margen resta lo recibido en órdenes y los gastos del evento
          {operating.revenueSource === "aceptada" ? " a la cotización aceptada" : " a la venta estimada"}.
          {operating.invoiced > 0 ? ` Facturas de proveedor: ${formatMoney(operating.invoiced)}.` : ""}
          {operating.openOrders > 0
            ? ` Hay ${operating.openOrders} orden(es) sin cerrar.`
            : ""}
        </p>
        {purchaseOrders.some((order) => isOpenPurchaseStatus(order.status)) ? (
          <ul className="meta" style={{ marginTop: 0 }}>
            {purchaseOrders
              .filter((order) => isOpenPurchaseStatus(order.status))
              .map((order) => (
                <li key={order.id}>
                  {order.supplierName || "Sin proveedor"} · {order.items.length} ítem(s)
                </li>
              ))}
          </ul>
        ) : null}
        <Link className="btn" to={`/compras/${eventId}`}>
          Ver compras y órdenes
        </Link>
      </section>
    </>
  );
}
