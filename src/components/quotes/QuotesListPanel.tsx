import { Link } from "react-router-dom";
import {
  formatDate,
  formatDateOnly,
  formatMoney,
  type EventSummary,
  type QuoteSummary,
} from "../../api";
import { EmptyState } from "../EmptyState";
import { SearchBar } from "../SearchBar";
import { QuoteBadge } from "../StatusBadge";
import { quoteMoney } from "../../quoteDisplay";
import type { CompanySettings } from "../../settings";
import { FLOW_COPY } from "../../../shared/flowUsability";
import { calendarDay } from "../../../shared/quoteOffer";

export function QuotesListPanel({
  quotes,
  visibleQuotes,
  events,
  settings,
  query,
  setQuery,
  loading,
  duplicating,
  quoteEmpty,
  quoteShareHref,
  onEdit,
  onCopyLink,
  onCreateVersion,
  onDuplicate,
  onDelete,
}: {
  quotes: QuoteSummary[];
  visibleQuotes: QuoteSummary[];
  events: EventSummary[];
  settings: CompanySettings;
  query: string;
  setQuery: (q: string) => void;
  loading: boolean;
  duplicating: boolean;
  quoteEmpty: { title: string; description: string };
  quoteShareHref: (q: QuoteSummary, eventDate: string | null | undefined, settings: CompanySettings) => string;
  onEdit: (q: QuoteSummary) => void;
  onCopyLink: (q: QuoteSummary) => void;
  onCreateVersion: (q: QuoteSummary) => void;
  onDuplicate: (id: number) => void;
  onDelete: (id: number) => void;
}) {
  return (
    <section className="panel">
      <h2>Guardadas</h2>
      <SearchBar
        value={query}
        onChange={setQuery}
        placeholder="Buscar cotización, cliente o evento…"
      />
      {loading ? (
        <div className="loading">Cargando…</div>
      ) : visibleQuotes.length === 0 ? (
        <EmptyState title={quoteEmpty.title} description={quoteEmpty.description} />
      ) : (
        <div className="list" style={{ marginTop: 12 }}>
          {visibleQuotes.map((q) => {
            const rowMoney = quoteMoney(q, settings);
            return (
              <div key={q.id} className="list-item">
                <div>
                  <h3>
                    {q.quoteNumber || `Cotización #${q.id}`} — {formatMoney(rowMoney.total)}
                    {q.version > 1 ? ` · v${q.version}` : ""}
                    {quotes.some((other) => other.eventId === q.eventId && other.version > q.version)
                      ? " · reemplazada"
                      : ""}
                  </h3>
                  <div className="meta">
                    {q.clientName} · {q.eventTitle} · {formatDate(q.quoteDate)}
                    {q.dueDate ? ` · cobro ${formatDateOnly(q.dueDate)}` : ""}
                    {q.validUntil ? ` · válida hasta ${formatDateOnly(`${calendarDay(q.validUntil)}T12:00:00`)}` : ""}
                    {rowMoney.addIva ? ` · IVA ${rowMoney.ivaRate}% incluido` : ""}
                    {rowMoney.foodCost > 0
                      ? ` · margen ${formatMoney(rowMoney.margin)}${rowMoney.marginPct != null ? ` (${rowMoney.marginPct}%)` : ""}`
                      : ""}
                    {rowMoney.deposit > 0
                      ? ` · pagado ${formatMoney(rowMoney.deposit)} · saldo ${formatMoney(rowMoney.balance)}`
                      : ""}
                  </div>
                </div>
                <div className="page-actions">
                  <QuoteBadge status={q.status} />
                  <button type="button" className="btn primary" onClick={() => onEdit(q)}>
                    Editar
                  </button>
                  {q.items.length > 0 ? (
                    <Link className="btn" to={`/cotizaciones/${q.id}/imprimir`}>
                      Ver para imprimir / PDF
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className="btn"
                      disabled
                      title="La cotización no tiene ítems; agrégale alguno para imprimirla o generar el PDF."
                    >
                      Ver para imprimir / PDF
                    </button>
                  )}
                  {q.items.length > 0 ? (
                    <a
                      className="btn"
                      href={quoteShareHref(
                        q,
                        events.find((ev) => ev.id === q.eventId)?.eventDate,
                        settings,
                      )}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Enviar por WhatsApp
                    </a>
                  ) : (
                    <button
                      type="button"
                      className="btn"
                      disabled
                      title="La cotización no tiene ítems; agrégale alguno para enviarla por WhatsApp."
                    >
                      Enviar por WhatsApp
                    </button>
                  )}
                  <button type="button" className="btn" onClick={() => onCopyLink(q)}>
                    Copiar enlace
                  </button>
                  {q.publicToken ? (
                    <Link className="btn" to={`/p/${q.publicToken}`}>
                      Ver como cliente
                    </Link>
                  ) : null}
                  <button
                    type="button"
                    className="btn"
                    title={FLOW_COPY.quoteVersion}
                    onClick={() => onCreateVersion(q)}
                  >
                    Nueva versión
                  </button>
                  <button
                    type="button"
                    className="btn"
                    title={FLOW_COPY.quoteDuplicate}
                    disabled={duplicating}
                    onClick={() => onDuplicate(q.id)}
                  >
                    Duplicar
                  </button>
                  <button
                    type="button"
                    className="btn danger"
                    onClick={() => onDelete(q.id)}
                  >
                    Eliminar
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
