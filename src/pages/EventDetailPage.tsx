import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  api,
  formatDate,
  formatMoney,
  getDataMode,
  toDatetimeLocal,
  type Client,
  type Ingredient,
  type PurchaseOrder,
  type QuoteSummary,
  type Recipe,
} from "../api";
import { ConfirmDialog } from "../components/ConfirmDialog";
import { FormField } from "../components/FormField";
import { PageHeader } from "../components/EmptyState";
import { EventMenuSection, type EventMenuRow } from "../components/events/EventMenuSection";
import { EventOpsSection } from "../components/events/EventOpsSection";
import { EventReadinessPanel } from "../components/events/EventReadinessPanel";
import { clearFieldValidity, onFieldInvalid, scrollToId } from "../formValidity";
import { COPY_CREATED_NOTICE, duplicateEvent } from "../../shared/duplicate";
import { FLOW_COPY } from "../../shared/flowUsability";
import { recipeFitsService } from "../../shared/recipeMeta";
import { estimateFoodCost } from "../../shared/shopping";
import { buildEventOperatingResult } from "../../shared/procurement";
import { type ShoppingReadiness } from "../../shared/eventReadiness";
import { eventReadyText, STOCK_SHORT_PREFIX } from "../../shared/eventConsumption";
import { whatsappPhoneUrl, whatsappTextUrl } from "../whatsapp";
import {
  REPEAT_INTERVALS,
  REPEAT_INTERVAL_LABELS,
  shiftEventDate,
  type RepeatInterval,
} from "../../shared/eventSeries";
import { clientMoneyFromQuotes, quoteMoney } from "../quoteDisplay";
import {
  EVENT_STATUSES,
  EVENT_STATUS_LABELS,
  SERVICE_TYPES,
  SERVICE_TYPE_LABELS,
  type EventInput,
  type EventStatus,
  type ServiceType,
} from "../../shared/types";
import {
  DIETARY_TAGS,
  DIETARY_TAG_LABELS,
  defaultPackingItems,
  sumExpenses,
  type DietaryTag,
  type EventExpense,
  type EventStaff,
  type PackingItem,
} from "../../shared/ops";

type MenuRow = EventMenuRow;

let menuKeySeq = 0;
function nextMenuKey() {
  menuKeySeq += 1;
  return `m-${menuKeySeq}`;
}

export function EventDetailPage() {
  const { id } = useParams();
  const [searchParams] = useSearchParams();
  const routeLocation = useLocation();
  const isNew = !id || id === "nuevo";
  const eventId = isNew ? null : Number(id);
  const navigate = useNavigate();
  const copyNotice =
    (routeLocation.state as { notice?: string } | null)?.notice === COPY_CREATED_NOTICE
      ? COPY_CREATED_NOTICE
      : "";

  const [clients, setClients] = useState<Client[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [ingredients, setIngredients] = useState<Ingredient[]>([]);
  const [title, setTitle] = useState("");
  const [clientId, setClientId] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [location, setLocation] = useState("");
  const [attendees, setAttendees] = useState(20);
  const [status, setStatus] = useState<EventStatus>("borrador");
  const [services, setServices] = useState<ServiceType[]>(["almuerzo"]);
  const [dietary, setDietary] = useState("");
  const [dietaryTags, setDietaryTags] = useState<DietaryTag[]>([]);
  const [setupTime, setSetupTime] = useState("");
  const [serviceTime, setServiceTime] = useState("");
  const [endTime, setEndTime] = useState("");
  const [venueContact, setVenueContact] = useState("");
  const [venuePhone, setVenuePhone] = useState("");
  const [packingItems, setPackingItems] = useState<PackingItem[]>(() => defaultPackingItems());
  const [expenses, setExpenses] = useState<EventExpense[]>([]);
  const [staff, setStaff] = useState<EventStaff[]>([]);
  const [notes, setNotes] = useState("");
  const [estimatedCost, setEstimatedCost] = useState("");
  const [menu, setMenu] = useState<MenuRow[]>([]);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(!isNew);
  const [trackedEventId, setTrackedEventId] = useState(eventId);
  if (trackedEventId !== eventId) {
    setTrackedEventId(eventId);
    if (!isNew) setLoading(true);
  }
  const [saving, setSaving] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const [askDelete, setAskDelete] = useState(false);
  const [askUnpaid, setAskUnpaid] = useState(false);
  const [pendingAction, setPendingAction] = useState<"save" | "shopping" | "series" | null>(null);
  const [savedStatus, setSavedStatus] = useState<EventStatus>("borrador");
  const [repeatKind, setRepeatKind] = useState<RepeatInterval | "">("");
  const [repeatExtra, setRepeatExtra] = useState(3);
  const [eventQuotes, setEventQuotes] = useState<QuoteSummary[]>([]);
  const [shoppingState, setShoppingState] = useState<ShoppingReadiness>("none");
  const [stockConsumed, setStockConsumed] = useState(false);
  const [askShort, setAskShort] = useState(false);
  const [shortMessage, setShortMessage] = useState("");
  const [purchaseOrders, setPurchaseOrders] = useState<PurchaseOrder[]>([]);

  function reportError(message: string) {
    setNotice("");
    setError(message);
    scrollToId("event-feedback");
  }

  const fechaParam = searchParams.get("fecha");
  const clienteParam = searchParams.get("cliente");
  const duplicarParam = searchParams.get("duplicar");

  useEffect(() => {
    setNotice(copyNotice);
  }, [copyNotice, eventId]);

  useEffect(() => {
    let alive = true;
    if (!isNew) setLoading(true);
    (async () => {
      try {
        const [c, r, ings] = await Promise.all([
          api.listClients(),
          api.listRecipes(),
          api.listIngredients(),
        ]);
        if (!alive) return;
        setClients(c);
        setRecipes(r);
        setIngredients(ings);
        const fecha = fechaParam;
        const dupId = duplicarParam && /^\d+$/.test(duplicarParam) ? Number(duplicarParam) : null;
        if (isNew && dupId) {
          const source = await api.getEvent(dupId);
          if (!alive) return;
          const draft = duplicateEvent(source);
          setTitle(draft.title);
          setClientId(String(draft.clientId));
          setEventDate(
            fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? `${fecha}T12:00` : "",
          );
          setLocation(draft.location ?? "");
          setAttendees(draft.attendees);
          setStatus(draft.status);
          setSavedStatus(draft.status);
          setServices(draft.services);
          setDietary(draft.dietaryRestrictions ?? "");
          setDietaryTags(draft.dietaryTags);
          setSetupTime(draft.setupTime ?? "");
          setServiceTime(draft.serviceTime ?? "");
          setEndTime(draft.endTime ?? "");
          setVenueContact(draft.venueContact ?? "");
          setVenuePhone(draft.venuePhone ?? "");
          setPackingItems(draft.packingItems.length ? draft.packingItems : defaultPackingItems());
          setExpenses(draft.expenses);
          setStaff(draft.staff);
          setNotes(draft.notes ?? "");
          setEstimatedCost(draft.estimatedCost != null ? String(draft.estimatedCost) : "");
          setMenu(
            draft.recipes.map((x) => ({
              key: nextMenuKey(),
              recipeId: x.recipeId,
              serviceType: x.serviceType,
              portions: x.portions,
              syncAttendees: x.portions === draft.attendees,
            })),
          );
          setShoppingState("none");
          setStockConsumed(false);
          setNotice("Copia lista: elige la fecha del evento y guarda.");
        } else if (isNew) {
          if (fecha && /^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
            setEventDate(`${fecha}T12:00`);
          }
          if (clienteParam && /^\d+$/.test(clienteParam)) {
            setClientId(clienteParam);
          }
        } else if (eventId) {
          const ev = await api.getEvent(eventId);
          if (!alive) return;
          setTitle(ev.title);
          setClientId(String(ev.clientId));
          setEventDate(toDatetimeLocal(ev.eventDate));
          setLocation(ev.location ?? "");
          setAttendees(ev.attendees);
          setStatus(ev.status);
          setSavedStatus(ev.status);
          setServices(ev.services);
          setDietary(ev.dietaryRestrictions ?? "");
          setDietaryTags(ev.dietaryTags ?? []);
          setSetupTime(ev.setupTime ?? "");
          setServiceTime(ev.serviceTime ?? "");
          setEndTime(ev.endTime ?? "");
          setVenueContact(ev.venueContact ?? "");
          setVenuePhone(ev.venuePhone ?? "");
          setPackingItems(ev.packingItems?.length ? ev.packingItems : defaultPackingItems());
          setExpenses(ev.expenses ?? []);
          setStaff(ev.staff ?? []);
          setNotes(ev.notes ?? "");
          setEstimatedCost(ev.estimatedCost != null ? String(ev.estimatedCost) : "");
          setMenu(
            ev.recipes.map((x) => ({
              key: nextMenuKey(),
              recipeId: x.recipeId,
              serviceType: x.serviceType,
              portions: x.portions,
              syncAttendees: x.portions === ev.attendees,
            })),
          );
          setShoppingState(ev.readiness.shopping);
          setStockConsumed(ev.stockConsumed);
        }
      } catch (e) {
        if (alive) reportError(e instanceof Error ? e.message : FLOW_COPY.eventLoad);
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [eventId, isNew, fechaParam, clienteParam, duplicarParam]);

  function setAttendeesAndSync(n: number) {
    const value = Math.max(1, n);
    setAttendees(value);
    setMenu((prev) =>
      prev.map((row) => (row.syncAttendees ? { ...row, portions: value } : row)),
    );
  }

  function toggleService(s: ServiceType) {
    setServices((prev) => {
      if (prev.includes(s)) {
        setMenu((m) => m.filter((row) => row.serviceType !== s));
        return prev.filter((x) => x !== s);
      }
      return [...prev, s];
    });
  }

  function addRecipeToService(serviceType: ServiceType) {
    const suitable = recipes.filter((r) =>
      recipeFitsService(r.suitableServices, serviceType),
    );
    const pick = suitable[0] ?? recipes[0];
    if (!pick) {
      reportError("No hay recetas. Crea una en Recetas y vuelve para armar el menú.");
      return;
    }
    setMenu((prev) => [
      ...prev,
      {
        key: nextMenuKey(),
        recipeId: pick.id,
        serviceType,
        portions: attendees,
        syncAttendees: true,
      },
    ]);
  }

  function updateMenuRow(key: string, patch: Partial<MenuRow>) {
    setMenu((prev) => prev.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  }

  function removeMenuRow(key: string) {
    setMenu((prev) => prev.filter((row) => row.key !== key));
  }

  function syncAllPortions() {
    setMenu((prev) => prev.map((row) => ({ ...row, portions: attendees, syncAttendees: true })));
  }

  const foodCost = useMemo(() => {
    const byId = new Map(ingredients.map((i) => [i.id, i]));
    const forCost = menu.map((row) => {
      const recipe = recipes.find((r) => r.id === row.recipeId);
      return {
        yieldPortions: recipe?.yieldPortions ?? 1,
        portions: row.portions,
        ingredients: (recipe?.ingredients ?? []).map((ing) => {
          const cat = byId.get(ing.ingredientId);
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
    return estimateFoodCost(forCost);
  }, [menu, recipes, ingredients]);

  const extraCost = sumExpenses(expenses);
  const totalCost = foodCost + extraCost;
  const salePrice = estimatedCost === "" ? 0 : Number(estimatedCost);
  const marginPct =
    salePrice > 0 && totalCost > 0 ? Math.round(((salePrice - totalCost) / salePrice) * 100) : null;
  const operating = useMemo(() => {
    const acceptedRevenue = eventQuotes
      .filter((quote) => quote.status === "aceptada")
      .reduce((sum, quote) => sum + quoteMoney(quote).total, 0);
    return buildEventOperatingResult({
      acceptedRevenue,
      estimatedSale: salePrice,
      estimatedFood: foodCost,
      expenses,
      orders: purchaseOrders,
    });
  }, [eventQuotes, salePrice, foodCost, expenses, purchaseOrders]);
  const quoteMoneyTotals = useMemo(() => clientMoneyFromQuotes(eventQuotes), [eventQuotes]);
  const latestQuote = useMemo(() => {
    if (!eventQuotes.length) return null;
    return [...eventQuotes].sort((a, b) => b.version - a.version || b.id - a.id)[0];
  }, [eventQuotes]);
  const latestQuoteMoney = latestQuote ? quoteMoney(latestQuote) : null;
  const readyClient = clients.find((client) => client.id === Number(clientId));
  const readyText = eventReadyText({
    title: title.trim() || "Evento",
    when: eventDate ? formatDate(eventDate) : "fecha por confirmar",
    location: location || null,
    balanceLabel:
      quoteMoneyTotals.billed > 0
        ? quoteMoneyTotals.balance > 0
          ? `Saldo pendiente: ${formatMoney(quoteMoneyTotals.balance)}`
          : "Saldo: pagado"
        : null,
  });
  const readyHref = whatsappPhoneUrl(readyClient?.phone ?? "", readyText) ?? whatsappTextUrl(readyText);

  const menuByService = useMemo(() => {
    const map = new Map<ServiceType, MenuRow[]>();
    for (const s of services) map.set(s, []);
    for (const row of menu) {
      if (!map.has(row.serviceType)) continue;
      map.get(row.serviceType)!.push(row);
    }
    return map;
  }, [menu, services]);

  const summaryParts = services.map((s) => {
    const count = menuByService.get(s)?.length ?? 0;
    return `${SERVICE_TYPE_LABELS[s]}: ${count} receta${count === 1 ? "" : "s"}`;
  });

  function buildPayload() {
    return {
      title: title.trim(),
      clientId: Number(clientId),
      eventDate: new Date(eventDate).toISOString(),
      location: location || null,
      attendees,
      status,
      dietaryRestrictions: dietary || null,
      dietaryTags,
      setupTime: setupTime || null,
      serviceTime: serviceTime || null,
      endTime: endTime || null,
      venueContact: venueContact || null,
      venuePhone: venuePhone || null,
      packingItems,
      expenses,
      staff,
      notes: notes || null,
      estimatedCost: estimatedCost === "" ? null : Number(estimatedCost),
      services,
      recipes: menu.map(({ recipeId, serviceType, portions }) => ({
        recipeId,
        serviceType,
        portions,
      })),
    };
  }

  function needsUnpaidWarning() {
    return status === "realizado" && savedStatus !== "realizado" && quoteMoneyTotals.balance > 0;
  }

  async function createSeriesCopies(payload: EventInput) {
    if (!repeatKind || repeatExtra < 1) return 0;
    const extra = Math.min(24, Math.floor(repeatExtra));
    for (let i = 1; i <= extra; i += 1) {
      await api.createEvent({
        ...payload,
        status: "borrador",
        eventDate: shiftEventDate(payload.eventDate, repeatKind, i),
      });
    }
    return extra;
  }

  async function persistEvent(
    action: "save" | "shopping" | "series",
    opts?: { skipUnpaid?: boolean; allowShort?: boolean },
  ) {
    if (action === "shopping") {
      if (services.length === 0) {
        reportError("Elige al menos un servicio (desayuno, almuerzo, cena u otro).");
        return;
      }
      if (menu.length === 0) {
        reportError("Agrega recetas al menú antes de generar la lista de compras.");
        return;
      }
    }
    if (action === "series") {
      if (!repeatKind || repeatExtra < 1) {
        reportError("Elige cada cuánto se repite y cuántas copias extra.");
        return;
      }
    }
    if (!opts?.skipUnpaid && needsUnpaidWarning()) {
      setPendingAction(action);
      setAskUnpaid(true);
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    let openedShort = false;
    try {
      const payload = { ...buildPayload(), allowShortStock: Boolean(opts?.allowShort) };
      if (isNew) {
        const created = await api.createEvent(payload);
        const extra = action === "shopping" ? 0 : await createSeriesCopies(payload);
        if (action === "shopping") {
          await api.getShoppingList(created.id, true);
          navigate(`/compras/${created.id}`);
          return;
        }
        navigate(extra > 0 ? "/eventos" : `/eventos/${created.id}`);
        return;
      }
      if (!eventId) throw new Error("No se pudo guardar el evento");
      const saved = await api.updateEvent(eventId, payload);
      setSavedStatus(saved.status);
      setStockConsumed(saved.stockConsumed);
      setShoppingState(saved.readiness.shopping);
      if (action === "series") {
        const extra = await createSeriesCopies(payload);
        navigate(extra > 0 ? "/eventos" : `/eventos/${eventId}`);
        return;
      }
      if (action === "shopping") {
        await api.getShoppingList(eventId, true);
        navigate(`/compras/${eventId}`);
        return;
      }
      setNotice(FLOW_COPY.eventSaved);
      scrollToId("event-feedback");
    } catch (err) {
      const message = err instanceof Error ? err.message : FLOW_COPY.eventSave;
      if (message.startsWith(STOCK_SHORT_PREFIX)) {
        setShortMessage(message);
        setPendingAction(action);
        setAskShort(true);
        openedShort = true;
        return;
      }
      reportError(message);
    } finally {
      setSaving(false);
      setAskUnpaid(false);
      if (!openedShort) setPendingAction(null);
    }
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    await persistEvent("save");
  }

  async function saveAndGenerateShopping() {
    await persistEvent("shopping");
  }

  async function onDelete() {
    if (!eventId) return;
    try {
      await api.deleteEvent(eventId);
      navigate("/eventos");
    } catch (err) {
      reportError(err instanceof Error ? err.message : "No se pudo eliminar el evento.");
      setAskDelete(false);
    }
  }

  async function onDuplicate() {
    if (!eventId || duplicating) return;
    if (getDataMode() !== "static") {
      navigate(`/eventos/nuevo?duplicar=${eventId}`);
      return;
    }
    setDuplicating(true);
    setError("");
    try {
      const created = await api.duplicateEvent(eventId);
      navigate(`/eventos/${created.id}`, { state: { notice: COPY_CREATED_NOTICE } });
    } catch (err) {
      reportError(err instanceof Error ? err.message : FLOW_COPY.eventDuplicateFail);
    } finally {
      setDuplicating(false);
    }
  }

  useEffect(() => {
    if (!eventId || isNew) {
      setEventQuotes([]);
      setPurchaseOrders([]);
      return;
    }
    let alive = true;
    void Promise.all([api.listQuotes(), api.listPurchaseOrders(eventId)]).then(([rows, orders]) => {
      if (!alive) return;
      setEventQuotes(rows.filter((q) => q.eventId === eventId));
      setPurchaseOrders(orders);
    });
    return () => {
      alive = false;
    };
  }, [eventId, isNew]);

  if (loading) return <div className="loading">Cargando evento…</div>;

  return (
    <div>
      <PageHeader
        title={isNew ? "Nuevo evento" : "Editar evento"}
        subtitle="Título, cliente, fecha y menú van primero. Lugar, horarios y gastos quedan más abajo."
        actions={
          !isNew && eventId ? (
            <>
              <Link className="btn primary" to={`/eventos/${eventId}/hoja`}>
                Hoja del día
              </Link>
              <button
                type="button"
                className="btn"
                title={FLOW_COPY.eventDuplicate}
                disabled={duplicating || saving}
                onClick={() => void onDuplicate()}
              >
                {duplicating ? "Duplicando…" : "Duplicar"}
              </button>
              <Link className="btn" to={`/compras/${eventId}`}>
                Ver compras
              </Link>
              <Link className="btn" to={`/cotizaciones?eventId=${eventId}`}>
                Cotizar
              </Link>
              <Link className="btn" to={`/eventos/${eventId}/produccion`}>
                Hoja de producción
              </Link>
            </>
          ) : null
        }
      />

      <div id="event-feedback">
        {error ? <div className="error-box">{error}</div> : null}
        {notice ? <p className="meta">{notice}</p> : null}
      </div>

      {!isNew && eventId ? (
        <EventReadinessPanel
          eventId={eventId}
          menuCount={menu.length}
          servicesCount={services.length}
          shoppingState={shoppingState}
          eventQuotes={eventQuotes}
          latestQuote={latestQuote}
          latestQuoteDeposit={latestQuoteMoney?.deposit ?? 0}
          quoteMoneyTotals={quoteMoneyTotals}
          packingItems={packingItems}
          stockConsumed={stockConsumed}
          readyHref={readyHref}
          operating={operating}
          purchaseOrders={purchaseOrders}
        />
      ) : null}

      <form
        className="panel form-grid"
        onSubmit={onSubmit}
        onChange={() => {
          setNotice("");
          setError("");
        }}
      >
        <div className="grid-2">
          <FormField label="Título *">
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onInput={clearFieldValidity}
              onInvalid={onFieldInvalid({ valueMissing: FLOW_COPY.fieldEventTitle })}
              required
            />
          </FormField>
          <FormField
            label="Cliente *"
            hint={
              clients.length === 0
                ? "Todavía no hay clientes. Créalos primero y vuelve a este formulario."
                : undefined
            }
          >
            <select
              value={clientId}
              onChange={(e) => {
                clearFieldValidity(e);
                setClientId(e.target.value);
              }}
              onInvalid={onFieldInvalid({ valueMissing: FLOW_COPY.fieldEventClient })}
              required
            >
              <option value="">{clients.length === 0 ? "Sin clientes" : "Elige un cliente…"}</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </FormField>
        </div>
        {clients.length === 0 ? (
          <Link className="btn" to="/clientes">
            Ir a clientes
          </Link>
        ) : null}

        <div className="grid-3">
          <FormField label="Fecha y hora *">
            <input
              type="datetime-local"
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              onInput={clearFieldValidity}
              onInvalid={onFieldInvalid({ valueMissing: FLOW_COPY.fieldEventDate })}
              required
            />
          </FormField>
          <FormField
            label="Asistentes *"
            hint="Las porciones del menú se actualizan solas (salvo que las hayas fijado a mano)."
          >
            <input
              type="number"
              min={1}
              value={attendees}
              onChange={(e) => setAttendeesAndSync(Number(e.target.value))}
              onInput={clearFieldValidity}
              onInvalid={onFieldInvalid({
                valueMissing: FLOW_COPY.fieldEventAttendees,
                rangeUnderflow: FLOW_COPY.fieldEventAttendees,
              })}
              required
            />
          </FormField>
          <FormField label="Estado">
            <select value={status} onChange={(e) => setStatus(e.target.value as EventStatus)}>
              {EVENT_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {EVENT_STATUS_LABELS[s]}
                </option>
              ))}
            </select>
          </FormField>
        </div>

        <div>
          <div className="field-label" style={{ marginBottom: 8 }}>
            Servicios del evento *
          </div>
          <div className="chips">
            {SERVICE_TYPES.map((s) => (
              <button
                key={s}
                type="button"
                className={`chip ${services.includes(s) ? "on" : ""}`}
                onClick={() => toggleService(s)}
              >
                {SERVICE_TYPE_LABELS[s]}
              </button>
            ))}
          </div>
        </div>

        <EventMenuSection
          services={services}
          recipes={recipes}
          menu={menu}
          menuByService={menuByService}
          attendees={attendees}
          dietaryTags={dietaryTags}
          summaryParts={summaryParts}
          onSyncAllPortions={syncAllPortions}
          onAddRecipeToService={addRecipeToService}
          onUpdateMenuRow={updateMenuRow}
          onRemoveMenuRow={removeMenuRow}
        />

        <div className="form-actions">
          <button className="btn primary" type="submit" disabled={saving}>
            {saving
              ? "Guardando…"
              : isNew && repeatKind
                ? "Guardar serie"
                : "Guardar evento"}
          </button>
          <button
            type="button"
            className="btn accent"
            disabled={saving}
            onClick={() => void saveAndGenerateShopping()}
          >
            {saving ? "Generando…" : "Generar lista de compras"}
          </button>
        </div>
        <p className="meta">Lugar, horarios, packing y gastos siguen más abajo. También puedes guardar al final.</p>

        <FormField label="Lugar">
          <input value={location} onChange={(e) => setLocation(e.target.value)} />
        </FormField>

        <div className="grid-3">
          <FormField label="Montaje" hint={FLOW_COPY.setupHint}>
            <input type="time" value={setupTime} onChange={(e) => setSetupTime(e.target.value)} />
          </FormField>
          <FormField label="Servicio">
            <input type="time" value={serviceTime} onChange={(e) => setServiceTime(e.target.value)} />
          </FormField>
          <FormField label="Término">
            <input type="time" value={endTime} onChange={(e) => setEndTime(e.target.value)} />
          </FormField>
        </div>

        <div className="grid-2">
          <FormField label="Contacto en el recinto">
            <input value={venueContact} onChange={(e) => setVenueContact(e.target.value)} />
          </FormField>
          <FormField label="Teléfono del recinto">
            <input value={venuePhone} onChange={(e) => setVenuePhone(e.target.value)} />
          </FormField>
        </div>

        <div className="grid-2">
          <FormField
            label="Se repite"
            hint={
              isNew
                ? "Crea más fechas con el mismo menú y cliente."
                : "Opcional: guarda este evento y crea fechas a futuro."
            }
          >
            <select
              value={repeatKind}
              onChange={(e) => setRepeatKind((e.target.value || "") as RepeatInterval | "")}
            >
              <option value="">No se repite</option>
              {REPEAT_INTERVALS.map((kind) => (
                <option key={kind} value={kind}>
                  {REPEAT_INTERVAL_LABELS[kind]}
                </option>
              ))}
            </select>
          </FormField>
          {repeatKind ? (
            <FormField label="Copias extra" hint="Además de este evento. Máximo 24.">
              <input
                type="number"
                min={1}
                max={24}
                value={repeatExtra}
                onChange={(e) => setRepeatExtra(Math.max(1, Number(e.target.value) || 1))}
              />
            </FormField>
          ) : null}
        </div>

        <FormField label="Restricciones alimentarias">
          <textarea
            value={dietary}
            onChange={(e) => setDietary(e.target.value)}
            placeholder="Ej. 3 vegetarianos, 1 sin gluten"
          />
        </FormField>
        <div>
          <div className="field-label" style={{ marginBottom: 8 }}>
            Alergias / dietas del evento
          </div>
          <div className="chips">
            {DIETARY_TAGS.map((tag) => (
              <button
                key={tag}
                type="button"
                className={`chip ${dietaryTags.includes(tag) ? "on" : ""}`}
                onClick={() =>
                  setDietaryTags((prev) =>
                    prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
                  )
                }
              >
                {DIETARY_TAG_LABELS[tag]}
              </button>
            ))}
          </div>
        </div>

        <div className="grid-2">
          <FormField
            label="Costo estimado (venta)"
            hint={
              totalCost > 0
                ? `Costo ingredientes ≈ ${formatMoney(foodCost)}${
                    extraCost > 0 ? ` + extras ${formatMoney(extraCost)}` : ""
                  }${marginPct != null ? ` · margen ${marginPct}%` : ""}. Puedes usarlo como base.`
                : "Se calcula solo si los ingredientes tienen precio."
            }
          >
            <div className="inline-row">
              <input
                type="number"
                min={0}
                step="1"
                value={estimatedCost}
                onChange={(e) => setEstimatedCost(e.target.value)}
              />
              {foodCost > 0 ? (
                <button
                  type="button"
                  className="btn"
                  onClick={() => setEstimatedCost(String(Math.round(foodCost)))}
                >
                  Usar costo ingredientes
                </button>
              ) : null}
            </div>
          </FormField>
          <FormField label="Notas">
            <textarea value={notes} onChange={(e) => setNotes(e.target.value)} />
          </FormField>
        </div>

        <EventOpsSection
          packingItems={packingItems}
          setPackingItems={setPackingItems}
          expenses={expenses}
          setExpenses={setExpenses}
          extraCost={extraCost}
          staff={staff}
          setStaff={setStaff}
        />

        <div className="form-actions">
          <button className="btn primary" type="submit" disabled={saving}>
            {saving
              ? "Guardando…"
              : isNew && repeatKind
                ? "Guardar serie"
                : "Guardar evento"}
          </button>
          <button
            type="button"
            className="btn accent"
            disabled={saving}
            onClick={() => void saveAndGenerateShopping()}
          >
            {saving ? "Generando…" : "Generar lista de compras"}
          </button>
          <Link className="btn ghost" to="/eventos">
            Volver
          </Link>
          {!isNew && eventId ? (
            <button
              type="button"
              className="btn"
              title={FLOW_COPY.eventDuplicate}
              disabled={duplicating || saving}
              onClick={() => void onDuplicate()}
            >
              {duplicating ? "Duplicando…" : "Duplicar"}
            </button>
          ) : null}
          {!isNew && repeatKind ? (
            <button
              type="button"
              className="btn"
              disabled={saving}
              onClick={() => void persistEvent("series")}
            >
              {saving ? "Creando…" : "Crear serie a futuro"}
            </button>
          ) : null}
          {!isNew ? (
            <button type="button" className="btn danger" onClick={() => setAskDelete(true)}>
              Eliminar
            </button>
          ) : null}
        </div>
      </form>

      <ConfirmDialog
        open={askDelete}
        title="Eliminar evento"
        message="Se borrarán también sus cotizaciones y listas de compras."
        onCancel={() => setAskDelete(false)}
        onConfirm={() => void onDelete()}
      />
      <ConfirmDialog
        open={askUnpaid}
        title="Hay saldo por cobrar"
        message={`Hay ${formatMoney(quoteMoneyTotals.balance)} pendiente en cotizaciones aceptadas. ¿Marcar el evento como realizado de todas formas?`}
        confirmLabel="Marcar realizado igual"
        danger={false}
        onCancel={() => {
          setAskUnpaid(false);
          setPendingAction(null);
        }}
        onConfirm={() => {
          const action = pendingAction ?? "save";
          void persistEvent(action, { skipUnpaid: true });
        }}
      />
      <ConfirmDialog
        open={askShort}
        title="No alcanza el stock"
        message={`${shortMessage} Puedes marcar el evento realizado y descontar solo lo que hay en bodega.`}
        confirmLabel="Descontar lo disponible"
        danger={false}
        onCancel={() => {
          setAskShort(false);
          setPendingAction(null);
        }}
        onConfirm={() => {
          const action = pendingAction ?? "save";
          setAskShort(false);
          void persistEvent(action, { skipUnpaid: true, allowShort: true });
        }}
      />
    </div>
  );
}
