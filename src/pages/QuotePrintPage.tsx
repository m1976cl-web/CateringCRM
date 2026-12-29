import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type QuoteDetail } from "../api";
import { useAuth } from "../components/AuthGate";
import { publicQuoteUrl } from "../publicQuote";
import { loadCompanySettings } from "../settings";
import { canEditQuotes } from "../../shared/roles";
import {
  buildClientQuoteDocument,
  formatClp,
  quoteWhatsappHref,
  whatsappQuoteMessage,
  type ClientQuoteDocument,
} from "../../shared/quoteClientShare";

export function QuotePrintPage() {
  const { user } = useAuth();
  if (!canEditQuotes(user.role)) {
    return (
      <div className="empty" style={{ margin: 24 }}>
        <h2>Cotización</h2>
        <p>Tu rol de cocina no ve cotizaciones.</p>
        <Link className="btn" to="/">
          Volver al inicio
        </Link>
      </div>
    );
  }
  return <QuotePrintSheet />;
}

function QuotePrintSheet() {
  const { id } = useParams();
  const [quote, setQuote] = useState<QuoteDetail | null>(null);
  const [error, setError] = useState("");
  const settings = loadCompanySettings();

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await api.getQuote(Number(id));
        if (alive) setQuote(data);
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : "No se pudo cargar");
      }
    })();
    return () => {
      alive = false;
    };
  }, [id]);

  if (error) return <div className="error-box" style={{ margin: 24 }}>{error}</div>;
  if (!quote) return <div className="loading">Cargando cotización…</div>;

  const doc = buildClientQuoteDocument({
    id: quote.id,
    quoteNumber: quote.quoteNumber,
    quoteDate: quote.quoteDate,
    version: quote.version,
    validUntil: quote.validUntil,
    items: quote.items,
    total: quote.total,
    notes: quote.notes,
    payments: quote.payments,
    depositAmount: quote.depositAmount,
    foodCost: quote.foodCost,
    eventTitle: quote.eventTitle,
    eventDate: quote.eventDate,
    location: quote.location,
    attendees: quote.attendees,
    clientName: quote.clientName,
    clientCompany: quote.clientCompany,
    clientPhone: quote.clientPhone,
    clientEmail: quote.clientEmail,
    companyName: settings.companyName,
    companyPhone: settings.phone,
    companyEmail: settings.email,
    companyAddress: settings.address,
    conditions: settings.quoteNotes,
    addIva: settings.addIva,
    ivaRate: settings.ivaRate,
  });
  const message = whatsappQuoteMessage({
    clientName: quote.clientName,
    companyName: settings.companyName,
    eventTitle: quote.eventTitle,
    eventDateLabel: doc.eventDateLabel,
    total: doc.totals.total,
    balance: doc.totals.balance,
    publicUrl: quote.publicToken ? publicQuoteUrl(quote.publicToken) : null,
  });
  const whatsappHref = quoteWhatsappHref(quote.clientPhone, message);
  const hasItems = quote.items.length > 0;

  return (
    <div className="print-page quote-sheet">
      <div className="print-actions">
        <button
          type="button"
          className="btn primary"
          onClick={() => window.print()}
          disabled={!hasItems}
          title={hasItems ? undefined : "La cotización no tiene ítems que imprimir."}
        >
          Imprimir / Guardar PDF
        </button>
        {hasItems ? (
          <a className="btn" href={whatsappHref} target="_blank" rel="noreferrer">
            Enviar por WhatsApp
          </a>
        ) : (
          <button
            type="button"
            className="btn"
            disabled
            title="Agrega ítems a la cotización para enviarla por WhatsApp."
          >
            Enviar por WhatsApp
          </button>
        )}
        <Link className="btn" to="/cotizaciones">
          Volver
        </Link>
      </div>
      <p className="meta quote-sheet-hint">
        En el diálogo del navegador, elige Imprimir y luego Guardar como PDF.
      </p>
      <QuoteSheet doc={doc} />
    </div>
  );
}

function money(value: number | null): string {
  return value == null ? "—" : formatClp(value);
}

function QuoteSheet({ doc }: { doc: ClientQuoteDocument }) {
  return (
    <article>
      <header className="print-header">
        <div>
          {doc.companyName ? <p className="quote-kicker">Cotización</p> : null}
          <h1>{doc.companyName ?? "Cotización"}</h1>
          {doc.companyMeta ? <p className="print-company-meta">{doc.companyMeta}</p> : null}
        </div>
        <div className="quote-sheet-meta">
          <div>
            <strong>{doc.quoteNumberLabel}</strong>
          </div>
          <div>Versión {doc.versionLabel}</div>
          <div>Fecha de la cotización: {doc.quoteDateLabel}</div>
          {doc.validUntilLabel ? <div>Válida hasta {doc.validUntilLabel}</div> : null}
        </div>
      </header>

      <section>
        <h2>Cliente</h2>
        <p>{doc.clientName}</p>
        <p>Empresa: {doc.clientCompany}</p>
        <p>Teléfono: {doc.clientPhone}</p>
        <p>Correo: {doc.clientEmail}</p>
      </section>

      <section>
        <h2>Evento</h2>
        <p>{doc.eventTitle}</p>
        <p>Fecha: {doc.eventDateLabel}</p>
        <p>Recinto: {doc.locationLabel}</p>
        <p>Asistentes: {doc.attendeesLabel}</p>
      </section>

      <table className="data quote-sheet-table">
        <thead>
          <tr>
            <th>Descripción</th>
            <th className="num">Cant.</th>
            <th className="num">Precio unitario</th>
            <th className="num">Subtotal</th>
          </tr>
        </thead>
        <tbody>
          {doc.lines.length === 0 ? (
            <tr>
              <td colSpan={4}>—</td>
            </tr>
          ) : (
            doc.lines.map((line, index) => (
              <tr key={`${line.description}-${index}`}>
                <td>{line.description}</td>
                <td className="num">{line.quantityLabel}</td>
                <td className="num">{money(line.unitPrice)}</td>
                <td className="num">{money(line.subtotal)}</td>
              </tr>
            ))
          )}
        </tbody>
      </table>

      <section className="quote-sheet-totals" aria-label="Totales">
        {doc.totals.addIva ? (
          <>
            <span>Neto</span>
            <span>{formatClp(doc.totals.net)}</span>
            <span>IVA {doc.totals.ivaRate}%</span>
            <span>{formatClp(doc.totals.iva)}</span>
          </>
        ) : null}
        <span className="grand">Total</span>
        <strong className="grand">{formatClp(doc.totals.total)}</strong>
        <span>Abonos recibidos</span>
        <strong>{formatClp(doc.totals.deposit)}</strong>
        <span className="grand">Saldo pendiente</span>
        <strong className="grand">{formatClp(doc.totals.balance)}</strong>
      </section>

      {doc.payments.length > 0 ? (
        <section>
          <h2>Abonos</h2>
          <ul className="quote-sheet-payments">
            {doc.payments.map((payment, index) => (
              <li key={`${payment.when}-${index}`}>
                {payment.when} · {payment.method} · {money(payment.amount)}
                {payment.notes ? ` — ${payment.notes}` : ""}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {doc.notes ? (
        <section>
          <h2>Notas</h2>
          <p className="quote-sheet-text">{doc.notes}</p>
        </section>
      ) : null}

      {doc.conditions ? (
        <section className="print-terms">
          <h2>Condiciones</h2>
          <p className="quote-sheet-text">{doc.conditions}</p>
        </section>
      ) : null}
    </article>
  );
}
