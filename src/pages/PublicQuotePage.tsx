import { useEffect, useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { api, formatDate, formatMoney } from "../api";
import type { PublicQuoteView } from "../publicQuote";
import { loadCompanySettings, normalizeCompanySettings, quoteTaxBreakdown } from "../settings";
import { QUOTE_STATUS_LABELS } from "../../shared/types";
import { calendarDay, isQuoteOfferOpen } from "../../shared/quoteOffer";

export function PublicQuotePage() {
  const rawToken = String(useParams().token ?? "");
  const token = decodeURIComponent(rawToken).trim();
  const [quote, setQuote] = useState<PublicQuoteView | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState("");
  const localSettings = loadCompanySettings();
  const effectiveSettings = useMemo(
    () => (quote?.company ? normalizeCompanySettings(quote.company) : localSettings),
    [quote?.company, localSettings],
  );

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await api.getPublicQuote(token);
        if (alive) setQuote(data);
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : "No se pudo abrir la cotización");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [token]);

  const tax = useMemo(
    () => (quote ? quoteTaxBreakdown(quote.total, effectiveSettings) : null),
    [quote, effectiveSettings],
  );

  async function respond(action: "accept" | "reject") {
    setSaving(true);
    setError("");
    try {
      const next = await api.respondPublicQuote(token, action);
      setQuote(next);
      setMsg(action === "accept" ? "Cotización aceptada. Gracias." : "Quedó marcada como rechazada.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo responder");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <div className="loading">Cargando cotización…</div>;
  if (error && !quote) {
    return (
      <div className="pin-gate">
        <div className="panel pin-card">
          <h1>Enlace no válido</h1>
          <p className="meta">{error}</p>
        </div>
      </div>
    );
  }
  if (!quote || !tax) return null;

  const decided = quote.status === "aceptada" || quote.status === "rechazada";
  const offerOpen = isQuoteOfferOpen(quote.validUntil);
  const superseded = Boolean(quote.superseded);
  const history = quote.history ?? [];
  const canAnswer = !decided && offerOpen && !superseded;
  const validLabel = quote.validUntil
    ? new Date(`${calendarDay(quote.validUntil)}T12:00:00`).toLocaleDateString("es-CL")
    : null;

  return (
    <div className="print-page" style={{ maxWidth: 720, margin: "0 auto", padding: 16 }}>
      <header className="print-header">
        <div>
          <p className="print-company-meta">
            {effectiveSettings.companyName || "CateringCRM"}
          </p>
          {effectiveSettings.phone || effectiveSettings.email || effectiveSettings.address ? (
            <p className="meta" style={{ margin: "2px 0 0" }}>
              {[effectiveSettings.phone, effectiveSettings.email, effectiveSettings.address]
                .filter(Boolean)
                .join(" · ")}
            </p>
          ) : null}
          <h1 style={{ margin: "4px 0 0", fontFamily: "Fraunces, Georgia, serif" }}>
            Cotización {quote.quoteNumber || `#${quote.id}`}
          </h1>
          {history.length > 1 ? (
            <p className="meta">
              Versión {quote.version} de {history.length}
              {superseded ? " · reemplazada" : ""}
            </p>
          ) : quote.version > 1 ? (
            <p className="meta">Versión {quote.version}</p>
          ) : null}
        </div>
        <div style={{ textAlign: "right" }}>
          <div>{QUOTE_STATUS_LABELS[quote.status]}</div>
          <div className="meta">{formatDate(quote.quoteDate)}</div>
          {validLabel ? <div className="meta">Válida hasta {validLabel}</div> : null}
        </div>
      </header>

      {error ? <div className="error-box">{error}</div> : null}
      {msg ? <p className="meta">{msg}</p> : null}

      <section className="panel" style={{ marginTop: 16 }}>
        <p>
          <strong>{quote.clientName}</strong>
          {quote.clientCompany ? ` · ${quote.clientCompany}` : ""}
        </p>
        <p className="meta" style={{ margin: 0 }}>
          {quote.eventTitle} · {formatDate(quote.eventDate)} · {quote.attendees} personas
          {quote.location ? ` · ${quote.location}` : ""}
        </p>
      </section>

      <div className="table-wrap" style={{ marginTop: 16 }}>
        <table className="data">
          <thead>
            <tr>
              <th>Descripción</th>
              <th>Cant.</th>
              <th>Precio</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {quote.items.map((item, i) => (
              <tr key={`${item.description}-${i}`}>
                <td>{item.description}</td>
                <td>{item.quantity}</td>
                <td>{formatMoney(item.unitPrice)}</td>
                <td>{formatMoney(item.quantity * item.unitPrice)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p style={{ textAlign: "right", marginTop: 12 }}>
        {tax.addIva ? (
          <>
            Neto {formatMoney(tax.net)} · IVA {tax.ivaRate}% {formatMoney(tax.iva)} ·{" "}
          </>
        ) : null}
        <strong>Total {formatMoney(tax.total)}</strong>
      </p>

      {history.length > 1 ? (
        <section className="panel" style={{ marginTop: 16 }}>
          <h3 style={{ marginTop: 0 }}>Versiones de esta cotización</h3>
          <ul className="meta" style={{ marginBottom: 0 }}>
            {history.map((revision) => {
              const revisionTotal = quoteTaxBreakdown(revision.total, effectiveSettings).total;
              return (
                <li key={revision.version}>
                  Versión {revision.version} · {formatDate(revision.quoteDate)} · {formatMoney(revisionTotal)} ·{" "}
                  {QUOTE_STATUS_LABELS[revision.status]}
                  {revision.version === quote.version ? " · esta" : ""}
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {quote.notes || effectiveSettings.quoteNotes ? (
        <section style={{ marginTop: 16 }}>
          {quote.notes ? (
            <>
              <h3>Notas</h3>
              <p style={{ whiteSpace: "pre-wrap" }}>{quote.notes}</p>
            </>
          ) : null}
          {effectiveSettings.quoteNotes ? (
            <p className="meta" style={{ whiteSpace: "pre-wrap", marginTop: quote.notes ? 8 : 0 }}>
              {effectiveSettings.quoteNotes}
            </p>
          ) : null}
        </section>
      ) : null}

      {canAnswer ? (
        <div className="form-actions" style={{ marginTop: 24 }}>
          <button
            type="button"
            className="btn primary"
            disabled={saving}
            onClick={() => void respond("accept")}
          >
            {saving ? "…" : "Aceptar cotización"}
          </button>
          <button type="button" className="btn" disabled={saving} onClick={() => void respond("reject")}>
            Rechazar
          </button>
        </div>
      ) : (
        <p className="meta" style={{ marginTop: 24 }}>
          {decided
            ? `Esta cotización ya fue ${quote.status === "aceptada" ? "aceptada" : "rechazada"}.`
            : superseded
              ? "Esta versión fue reemplazada. Pide el enlace de la más nueva."
              : "Esta cotización ya no está vigente. Pide una versión nueva."}
        </p>
      )}
    </div>
  );
}
