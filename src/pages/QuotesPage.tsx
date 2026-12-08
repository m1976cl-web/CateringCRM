import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  api,
  formatDate,
  formatDateOnly,
  formatMoney,
  getDataMode,
  toDatetimeLocal,
  type EventDetail,
  type EventSummary,
  type QuoteSummary,
} from "../api";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { EmptyState, PageHeader } from "../components/EmptyState";
import { FormField } from "../components/FormField";
import { QuoteBadge } from "../components/StatusBadge";
import { SearchBar } from "../components/SearchBar";
import { estimateFoodCost } from "../../shared/shopping";
import { matchesQuery } from "../search";
import { loadCompanySettings, quoteTaxBreakdown, type CompanySettings } from "../settings";
import { quoteMoney } from "../quoteDisplay";
import { nextQuoteNumber } from "../quotes";
import { sumPayments } from "../../shared/quoteLifecycle";
import { publicQuoteUrl } from "../publicQuote";
import {
  clientQuotePaid,
  clientQuoteTotals,
  formatQuoteDateTime,
  quoteWhatsappHref,
  whatsappQuoteMessage,
} from "../../shared/quoteClientShare";
import { useAuth } from "../components/AuthGate";
import { clearFieldValidity, onFieldInvalid, scrollToId } from "../formValidity";
import { COPY_CREATED_NOTICE, duplicateQuote } from "../../shared/duplicate";
import {
  FLOW_COPY,
  canAutofillQuoteFromEvent,
  dueDateOrEventDay,
  emptyListCopy,
  quoteCopiedMessage,
  quoteItemsForSave,
} from "../../shared/flowUsability";
import { canEditQuotes } from "../../shared/roles";
import { addCalendarDays, calendarDay } from "../../shared/quoteOffer";
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  QUOTE_STATUSES,
  QUOTE_STATUS_LABELS,
  SERVICE_TYPE_LABELS,
  quoteTotal,
  type PaymentMethod,
  type QuoteItem,
  type QuotePaymentInput,
  type QuoteStatus,
} from "../../shared/types";

const blankItem = (): QuoteItem => ({ description: "", quantity: 1, unitPrice: 0 });

function blankPayment(amount = 0): QuotePaymentInput {
  return {
    amount,
    paidAt: new Date().toISOString(),
    method: "transferencia",
    notes: "",
  };
}

function quoteShareHref(
  q: QuoteSummary,
  eventDate: string | null | undefined,
  settings: CompanySettings,
): string {
  const totals = clientQuoteTotals(q.total, clientQuotePaid(q), {
    addIva: settings.addIva,
    ivaRate: settings.ivaRate,
  });
  const text = whatsappQuoteMessage({
    clientName: q.clientName,
    companyName: settings.companyName,
    eventTitle: q.eventTitle,
    eventDateLabel: formatQuoteDateTime(eventDate),
    total: totals.total,
    balance: totals.balance,
    publicUrl: q.publicToken ? publicQuoteUrl(q.publicToken) : null,
  });
  return quoteWhatsappHref(q.clientPhone, text);
}

export function QuotesPage() {
  const { user } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const [quotes, setQuotes] = useState<QuoteSummary[]>([]);
  const [events, setEvents] = useState<EventSummary[]>([]);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [eventId, setEventId] = useState("");
  const [quoteNumber, setQuoteNumber] = useState("");
  const [quoteDate, setQuoteDate] = useState(toDatetimeLocal(new Date()));
  const [status, setStatus] = useState<QuoteStatus>("borrador");
  const [notes, setNotes] = useState("");
  const [payments, setPayments] = useState<QuotePaymentInput[]>([]);
  const [foodCost, setFoodCost] = useState(0);
  const [saveMsg, setSaveMsg] = useState("");
  const [items, setItems] = useState<QuoteItem[]>([blankItem()]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [deleteId, setDeleteId] = useState<number | null>(null);
  const [prefillDone, setPrefillDone] = useState(false);
  const [query, setQuery] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [validUntil, setValidUntil] = useState(() =>
    addCalendarDays(new Date(), loadCompanySettings().quoteValidityDays || 15),
  );
  const [linkMsg, setLinkMsg] = useState("");
  const fillSeq = useRef(0);
  const settings = loadCompanySettings();

  const total = useMemo(() => quoteTotal(items), [items]);
  const tax = useMemo(() => quoteTaxBreakdown(total, settings), [total, settings]);
  const paid = useMemo(() => sumPayments(payments), [payments]);
  const money = useMemo(() => quoteMoney({ total, depositAmount: paid, foodCost }, settings), [total, paid, foodCost, settings]);
  const visibleQuotes = useMemo(
    () =>
      quotes.filter((q) =>
        matchesQuery(query, q.quoteNumber, q.clientName, q.eventTitle, q.status),
      ),
    [quotes, query],
  );
  const editingQuote = useMemo(
    () => (editingId == null ? null : quotes.find((q) => q.id === editingId) ?? null),
    [editingId, quotes],
  );
  const quoteEmpty = emptyListCopy(
    Boolean(query.trim()),
    "Sin cotizaciones",
    FLOW_COPY.quotesEmpty,
    FLOW_COPY.quotesSearch,
  );

  async function load(opts?: { silent?: boolean }) {
    if (!opts?.silent) setLoading(true);
    try {
      const [q, e] = await Promise.all([api.listQuotes(), api.listEvents()]);
      setQuotes(q);
      setEvents(e);
      setError("");
      return q;
    } catch (err) {
      setError(err instanceof Error ? err.message : FLOW_COPY.quotesLoad);
      scrollToId("quote-feedback");
      return [] as QuoteSummary[];
    } finally {
      if (!opts?.silent) setLoading(false);
    }
  }

  useEffect(() => {
    void load().then((q) => {
      setQuoteNumber((cur) => cur || nextQuoteNumber(q));
    });
  }, []);

  useEffect(() => {
    const quoteId = searchParams.get("cotizacion");
    if (quoteId) {
      if (loading) return;
      const row = quotes.find((q) => String(q.id) === quoteId);
      if (!row) {
        setError(FLOW_COPY.quoteMissing);
      } else {
        startEdit(row);
      }
      setPrefillDone(true);
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          next.delete("cotizacion");
          return next;
        },
        { replace: true },
      );
      return;
    }
    if (prefillDone) return;
    const fromUrl = searchParams.get("eventId");
    if (!fromUrl || events.length === 0) return;
    setEventId(fromUrl);
    void (async () => {
      try {
        await fillFromEventId(Number(fromUrl));
        setPrefillDone(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : FLOW_COPY.quoteCopyFail);
        setPrefillDone(true);
      }
    })();
  }, [searchParams, events, quotes, loading, prefillDone, setSearchParams]);

  function reset(list: QuoteSummary[] = quotes) {
    setEditingId(null);
    setEventId("");
    setQuoteNumber(nextQuoteNumber(list));
    setQuoteDate(toDatetimeLocal(new Date()));
    setStatus("borrador");
    setNotes("");
    setPayments([]);
    setFoodCost(0);
    setItems([blankItem()]);
    setDueDate("");
    setValidUntil(addCalendarDays(new Date(), settings.quoteValidityDays || 15));
  }

  function startEdit(q: QuoteSummary) {
    setEditingId(q.id);
    setEventId(String(q.eventId));
    setQuoteNumber(q.quoteNumber ?? "");
    setQuoteDate(toDatetimeLocal(q.quoteDate));
    setStatus(q.status);
    setNotes(q.notes ?? "");
    setPayments(q.payments?.length ? q.payments.map((p) => ({ ...p })) : []);
    setFoodCost(q.foodCost ?? 0);
    setItems(q.items.length ? q.items : [blankItem()]);
    setDueDate(q.dueDate ? toDatetimeLocal(q.dueDate) : "");
    setValidUntil(
      q.validUntil
        ? calendarDay(q.validUntil)
        : addCalendarDays(q.quoteDate, settings.quoteValidityDays || 15),
    );
    scrollToId("quote-form");
  }

  async function createVersion(q: QuoteSummary) {
    try {
      const created = await api.duplicateQuote(q.id);
      const list = await load({ silent: true });
      const row = list.find((x) => x.id === created.id) ?? created;
      startEdit(row);
      setSaveMsg(`Nueva versión ${created.version} en borrador.`);
      scrollToId("quote-feedback");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo crear la versión");
    }
  }

  async function copyPublicLink(q: QuoteSummary) {
    if (!q.publicToken) {
      setError("Esta cotización aún no tiene enlace público. Guárdala de nuevo.");
      return;
    }
    const url = publicQuoteUrl(q.publicToken);
    try {
      await navigator.clipboard.writeText(url);
      setLinkMsg(`Enlace copiado: ${url}`);
    } catch {
      setLinkMsg(url);
    }
  }

  async function duplicateSavedQuote(id: number) {
    if (duplicating) return;
    setDuplicating(true);
    setError("");
    setLinkMsg("");
    try {
      if (getDataMode() !== "static") {
        const source = quotes.find((quote) => quote.id === id) ?? (await api.getQuote(id));
        const draft = duplicateQuote(source, source.eventId);
        setEditingId(null);
        setEventId("");
        setQuoteNumber(nextQuoteNumber(quotes));
        setQuoteDate(toDatetimeLocal(new Date()));
        setStatus("borrador");
        setNotes(draft.notes ?? "");
        setPayments([]);
        setFoodCost(draft.foodCost);
        setItems(draft.items.length ? draft.items : [blankItem()]);
        setDueDate("");
        setValidUntil(addCalendarDays(new Date(), settings.quoteValidityDays || 15));
        setSaveMsg("Copia lista en borrador: elige el evento y guarda.");
        scrollToId("quote-form");
        return;
      }
      const created = await api.copyQuote(id);
      const list = await load({ silent: true });
      const row = list.find((quote) => quote.id === created.id) ?? created;
      startEdit(row);
      setSaveMsg(COPY_CREATED_NOTICE);
      scrollToId("quote-feedback");
    } catch (err) {
      setSaveMsg("");
      setError(err instanceof Error ? err.message : FLOW_COPY.quoteDuplicateFail);
      scrollToId("quote-feedback");
    } finally {
      setDuplicating(false);
    }
  }

  async function fillFromEventId(id: number) {
    const seq = ++fillSeq.current;
    const ev = await api.getEvent(id);
    if (seq !== fillSeq.current) return;
    const ingredients = await api.listIngredients();
    if (seq !== fillSeq.current) return;
    const recipes = await api.listRecipes();
    if (seq !== fillSeq.current) return;
    const byIng = new Map(ingredients.map((i) => [i.id, i]));
    const forCost = ev.recipes.map((row) => {
      const recipe = recipes.find((r) => r.id === row.recipeId);
      return {
        yieldPortions: recipe?.yieldPortions ?? 1,
        portions: row.portions,
        ingredients: (recipe?.ingredients ?? []).map((ing) => {
          const cat = byIng.get(ing.ingredientId);
          return {
            ingredientId: ing.ingredientId,
            name: cat?.name ?? ing.name,
            unit: cat?.unit ?? ing.unit,
            quantity: ing.quantity,
            supplierId: cat?.supplierId ?? null,
            supplierName: cat?.supplierName ?? null,
            unitPrice: cat?.unitPrice ?? null,
          };
        }),
      };
    });
    const estimatedFood = estimateFoodCost(forCost);
    const sale = ev.estimatedCost ?? estimatedFood;
    applyEventFill(ev, sale, estimatedFood);
  }

  function applyEventFill(ev: EventDetail, sale: number, foodCost: number) {
    setItems([
      {
        description: `Servicio de catering — ${ev.title} (${ev.attendees} personas)`,
        quantity: 1,
        unitPrice: Math.round(sale),
      },
    ]);
    setNotes(
      [
        ev.services.length
          ? `Servicios: ${ev.services.map((s) => SERVICE_TYPE_LABELS[s]).join(", ")}`
          : null,
        ev.dietaryRestrictions ? `Restricciones: ${ev.dietaryRestrictions}` : null,
      ]
        .filter(Boolean)
        .join("\n"),
    );
    setFoodCost(Math.round(foodCost));
    setDueDate((current) => dueDateOrEventDay(current, toDatetimeLocal(ev.eventDate)));
    setError("");
    setSaveMsg(quoteCopiedMessage(sale > 0));
    scrollToId("quote-feedback");
  }

  async function copyFromEvent(id = Number(eventId)) {
    if (!id) return;
    try {
      await fillFromEventId(id);
    } catch (e) {
      setSaveMsg("");
      setError(e instanceof Error ? e.message : FLOW_COPY.quoteCopyFail);
      scrollToId("quote-feedback");
    }
  }

  function onPickEvent(value: string) {
    setEventId(value);
    if (!value) return;
    const summary = events.find((ev) => String(ev.id) === value);
    if (summary) {
      setDueDate((current) => dueDateOrEventDay(current, toDatetimeLocal(summary.eventDate)));
    }
    if (
      !canAutofillQuoteFromEvent({
        editing: editingId != null,
        items,
        notes,
        paymentCount: payments.length,
      })
    ) {
      return;
    }
    void copyFromEvent(Number(value));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const prepared = quoteItemsForSave(items);
    if (prepared.error) {
      setSaveMsg("");
      setError(prepared.error);
      scrollToId("quote-feedback");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const payload = {
        eventId: Number(eventId),
        quoteNumber: quoteNumber.trim() || nextQuoteNumber(quotes),
        quoteDate: new Date(quoteDate).toISOString(),
        items: prepared.items,
        notes: notes || null,
        status,
        foodCost,
        payments,
        dueDate: dueDate ? new Date(dueDate).toISOString() : null,
        validUntil,
      };
      if (editingId) await api.updateQuote(editingId, payload);
      else await api.createQuote(payload);
      const q = await load({ silent: true });
      reset(q);
      setSaveMsg(
        status === "aceptada"
          ? "Guardada. El evento pasó a Confirmado."
          : status === "enviada"
            ? "Guardada. Si el evento estaba en borrador, ahora está Cotizado."
            : "Cotización guardada.",
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : FLOW_COPY.quoteSave);
      scrollToId("quote-feedback");
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteId) return;
    const wasEditing = editingId === deleteId;
    try {
      await api.deleteQuote(deleteId);
      setDeleteId(null);
      const q = await load({ silent: true });
      if (wasEditing) reset(q);
    } catch (err) {
      setError(err instanceof Error ? err.message : FLOW_COPY.quoteDelete);
      scrollToId("quote-feedback");
      setDeleteId(null);
    }
  }

  if (!canEditQuotes(user.role)) {
    return (
      <div className="empty">
        <h2>Cotizaciones</h2>
        <p>Tu rol de cocina no edita cotizaciones. Usa eventos y la hoja de producción.</p>
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="Cotizaciones"
        subtitle="Arma la propuesta desde el evento, imprímela o compártela por WhatsApp."
      />
      <div id="quote-feedback">
        {error ? <div className="error-box">{error}</div> : null}
        {saveMsg ? <p className="meta">{saveMsg}</p> : null}
        {linkMsg ? <p className="meta">{linkMsg}</p> : null}
      </div>

      <div className="split">
        <form
          id="quote-form"
          className="panel form-grid"
          onSubmit={onSubmit}
          onChange={() => {
            setSaveMsg("");
            setError("");
          }}
        >
          <h2>{editingId ? "Editar cotización" : "Nueva cotización"}</h2>
          {editingQuote ? (
            <>
              <div className="form-actions">
                <Link className="btn" to={`/cotizaciones/${editingQuote.id}/imprimir`}>
                  Ver para imprimir / PDF
                </Link>
                <a
                  className="btn"
                  href={quoteShareHref(
                    editingQuote,
                    events.find((ev) => ev.id === editingQuote.eventId)?.eventDate,
                    settings,
                  )}
                  target="_blank"
                  rel="noreferrer"
                >
                  Enviar por WhatsApp
                </a>
              </div>
              <p className="meta">Estos botones usan la cotización guardada.</p>
            </>
          ) : (
            <p className="meta">Guarda la cotización para imprimirla o enviarla por WhatsApp.</p>
          )}
          <FormField
            label="Evento *"
            hint={events.length > 0 ? FLOW_COPY.quoteEventHint : undefined}
          >
            <select
              value={eventId}
              onChange={(e) => {
                clearFieldValidity(e);
                onPickEvent(e.target.value);
              }}
              onInvalid={onFieldInvalid({ valueMissing: FLOW_COPY.fieldQuoteEvent })}
              required
            >
              <option value="">{events.length === 0 ? "Sin eventos" : "Elige un evento…"}</option>
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.title} — {ev.clientName} — {formatDate(ev.eventDate)}
                </option>
              ))}
            </select>
          </FormField>
          {!loading && events.length === 0 ? (
            <p className="meta">
              {FLOW_COPY.quoteNoEvents} <Link to="/eventos/nuevo">Crea el evento</Link> y vuelve para cotizar.
            </p>
          ) : null}
          <div className="form-actions">
            <button
              type="button"
              className="btn"
              title="Reemplaza el ítem y las notas con los datos del evento."
              onClick={() => void copyFromEvent()}
              disabled={!eventId}
            >
              Copiar datos del evento
            </button>
          </div>
          <div className="grid-3">
            <FormField label="Número" hint={FLOW_COPY.quoteNumberHint}>
              <input value={quoteNumber} onChange={(e) => setQuoteNumber(e.target.value)} />
            </FormField>
            <FormField label="Fecha">
              <input
                type="datetime-local"
                value={quoteDate}
                onChange={(e) => setQuoteDate(e.target.value)}
              />
            </FormField>
            <FormField
              label="Estado"
              hint={
                status === "aceptada"
                  ? "Al guardar, el evento queda Confirmado."
                  : status === "enviada"
                    ? "Al guardar, un evento en borrador pasa a Cotizado."
                    : undefined
              }
            >
              <select value={status} onChange={(e) => setStatus(e.target.value as QuoteStatus)}>
                {QUOTE_STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {QUOTE_STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
            </FormField>
          </div>
          <div className="grid-2">
          <FormField label="Vencimiento / cobro" hint="Fecha para la cola de cobranza. Por defecto, el día del evento.">
            <input type="datetime-local" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </FormField>
          <FormField
            label="Válida hasta"
            hint="Después de este día el cliente sigue viendo el enlace, pero ya no puede aceptar ni rechazar."
          >
            <input
              type="date"
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
              onInput={clearFieldValidity}
              onInvalid={onFieldInvalid({ valueMissing: FLOW_COPY.fieldQuoteValid })}
              required
            />
          </FormField>
          </div>

          <div>
            <div className="page-header" style={{ marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}>Ítems</h3>
              <button
                type="button"
                className="btn"
                onClick={() => setItems([...items, blankItem()])}
              >
                Agregar ítem
              </button>
            </div>
            {items.length === 0 ? (
              <p className="meta">Agrega al menos un ítem con descripción y cantidad.</p>
            ) : null}
            {items.map((item, idx) => (
              <div key={idx} className="inline-row" style={{ marginBottom: 8 }}>
                <div style={{ flex: "2 1 16rem" }}>
                <FormField label="Descripción">
                  <input
                    value={item.description}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...item, description: e.target.value };
                      setItems(next);
                    }}
                  />
                </FormField>
                </div>
                <FormField label="Cantidad">
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    value={item.quantity}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...item, quantity: Number(e.target.value) };
                      setItems(next);
                    }}
                  />
                </FormField>
                <FormField label="Precio unitario">
                  <input
                    type="number"
                    min={0}
                    step="1"
                    value={item.unitPrice}
                    onChange={(e) => {
                      const next = [...items];
                      next[idx] = { ...item, unitPrice: Number(e.target.value) };
                      setItems(next);
                    }}
                  />
                </FormField>
                <button
                  type="button"
                  className="btn danger"
                  style={{ flex: "0 0 auto" }}
                  onClick={() => setItems(items.filter((_, i) => i !== idx))}
                >
                  Quitar
                </button>
              </div>
            ))}
            <div className="quote-totals">
              {tax.addIva ? (
                <>
                  <span className="meta">Neto: {formatMoney(tax.net)}</span>
                  <span className="meta">
                    IVA {tax.ivaRate}%: {formatMoney(tax.iva)}
                  </span>
                  <strong className="grand">Total: {formatMoney(tax.total)}</strong>
                </>
              ) : (
                <strong className="grand">Total: {formatMoney(tax.total)}</strong>
              )}
              {money.foodCost > 0 ? (
                <>
                  <span className="meta">Costo ingredientes: {formatMoney(money.foodCost)}</span>
                  <span className={`meta ${money.margin < 0 ? "tone-warn" : ""}`}>
                    Margen: {formatMoney(money.margin)}
                    {money.marginPct != null ? ` (${money.marginPct}%)` : ""}
                  </span>
                </>
              ) : null}
              {money.deposit > 0 ? (
                <>
                  <span className="meta">Pagado: {formatMoney(money.deposit)}</span>
                  <strong>Saldo: {formatMoney(money.balance)}</strong>
                </>
              ) : (
                <span className="meta">Sin abonos · saldo {formatMoney(money.balance)}</span>
              )}
            </div>
          </div>

          <div>
            <div className="page-header" style={{ marginBottom: 8 }}>
              <h3 style={{ margin: 0 }}>Abonos</h3>
              <div className="page-actions">
                <button
                  type="button"
                  className="btn"
                  disabled={tax.total <= 0}
                  onClick={() => setPayments([...payments, blankPayment(Math.round(tax.total * 0.3))])}
                >
                  + 30%
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={tax.total <= 0}
                  onClick={() => setPayments([...payments, blankPayment(Math.round(tax.total * 0.5))])}
                >
                  + 50%
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => setPayments([...payments, blankPayment()])}
                >
                  Agregar abono
                </button>
              </div>
            </div>
            {payments.length === 0 ? (
              <p className="meta">Registra cada pago del cliente. El saldo se ve también en el evento.</p>
            ) : (
              payments.map((pay, idx) => (
                <div key={pay.id ?? `p-${idx}`} className="inline-row" style={{ marginBottom: 8 }}>
                  <FormField label="Monto">
                    <input
                      type="number"
                      min={0}
                      step="1"
                      value={pay.amount}
                      onChange={(e) => {
                        const next = [...payments];
                        next[idx] = { ...pay, amount: Number(e.target.value) || 0 };
                        setPayments(next);
                      }}
                    />
                  </FormField>
                  <FormField label="Fecha">
                    <input
                      type="datetime-local"
                      value={toDatetimeLocal(pay.paidAt)}
                      onChange={(e) => {
                        const next = [...payments];
                        next[idx] = {
                          ...pay,
                          paidAt: e.target.value ? new Date(e.target.value).toISOString() : pay.paidAt,
                        };
                        setPayments(next);
                      }}
                    />
                  </FormField>
                  <FormField label="Medio">
                    <select
                      value={pay.method}
                      onChange={(e) => {
                        const next = [...payments];
                        next[idx] = { ...pay, method: e.target.value as PaymentMethod };
                        setPayments(next);
                      }}
                    >
                      {PAYMENT_METHODS.map((m) => (
                        <option key={m} value={m}>
                          {PAYMENT_METHOD_LABELS[m]}
                        </option>
                      ))}
                    </select>
                  </FormField>
                  <button
                    type="button"
                    className="btn danger"
                    onClick={() => setPayments(payments.filter((_, i) => i !== idx))}
                  >
                    Quitar
                  </button>
                </div>
              ))
            )}
          </div>

          <FormField label="Notas">
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>

          <div className="form-actions">
            <button className="btn primary" type="submit" disabled={saving}>
              {saving ? "Guardando…" : "Guardar cotización"}
            </button>
            {editingId ? (
              <>
                <button
                  type="button"
                  className="btn"
                  title={FLOW_COPY.quoteDuplicate}
                  disabled={saving || duplicating}
                  onClick={() => void duplicateSavedQuote(editingId)}
                >
                  Duplicar
                </button>
                <button type="button" className="btn ghost" onClick={() => reset()}>
                  Cancelar
                </button>
              </>
            ) : null}
          </div>
        </form>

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
                    <button type="button" className="btn primary" onClick={() => startEdit(q)}>
                      Editar
                    </button>
                    <Link className="btn" to={`/cotizaciones/${q.id}/imprimir`}>
                      Ver para imprimir / PDF
                    </Link>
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
                    <button type="button" className="btn" onClick={() => void copyPublicLink(q)}>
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
                      onClick={() => void createVersion(q)}
                    >
                      Nueva versión
                    </button>
                    <button
                      type="button"
                      className="btn"
                      title={FLOW_COPY.quoteDuplicate}
                      disabled={duplicating}
                      onClick={() => void duplicateSavedQuote(q.id)}
                    >
                      Duplicar
                    </button>
                    <button
                      type="button"
                      className="btn danger"
                      onClick={() => setDeleteId(q.id)}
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
      </div>

      <ConfirmDialog
        open={deleteId !== null}
        title="Eliminar cotización"
        message={FLOW_COPY.quoteDeleteConfirm}
        onCancel={() => setDeleteId(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
