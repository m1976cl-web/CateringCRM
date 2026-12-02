import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, type Client, type EventDetail, type Recipe } from "../api";
import { useAuth } from "../components/AuthGate";
import {
  buildDaySheet,
  canViewDaySheet,
  DAY_SHEET_EMPTY,
  type DaySheet,
  type DaySheetSource,
} from "../../shared/daySheet";

function toSource(event: EventDetail, client: Client | null, recipes: Recipe[]): DaySheetSource {
  return {
    title: event.title,
    eventDate: event.eventDate,
    location: event.location,
    attendees: event.attendees,
    dietaryRestrictions: event.dietaryRestrictions,
    dietaryTags: event.dietaryTags,
    setupTime: event.setupTime,
    serviceTime: event.serviceTime,
    endTime: event.endTime,
    venueContact: event.venueContact,
    venuePhone: event.venuePhone,
    notes: event.notes,
    clientName: client?.name?.trim() || event.clientName || null,
    clientCompany: client?.company ?? null,
    clientPhone: client?.phone ?? null,
    clientEmail: client?.email ?? null,
    packingItems: event.packingItems,
    staff: event.staff,
    menu: event.recipes.map((row) => ({
      recipeId: row.recipeId,
      serviceType: row.serviceType,
      portions: row.portions,
      recipeName: row.recipeName,
    })),
    recipes: recipes.map((recipe) => ({
      id: recipe.id,
      name: recipe.name,
      yieldPortions: recipe.yieldPortions,
      instructions: recipe.instructions,
      allergenTags: recipe.allergenTags,
      ingredients: recipe.ingredients.map((item) => ({
        name: item.name,
        unit: item.unit,
        quantity: item.quantity,
      })),
    })),
  };
}

export function DaySheetPage() {
  const { id } = useParams();
  const { user } = useAuth();
  const [sheet, setSheet] = useState<DaySheet | null>(null);
  const [error, setError] = useState("");
  const allowed = canViewDaySheet(user.role);

  useEffect(() => {
    if (!allowed) return;
    const eventId = Number(id);
    if (!Number.isInteger(eventId) || eventId <= 0) {
      setError("No encontramos ese evento.");
      return;
    }
    let alive = true;
    (async () => {
      try {
        const [event, recipes] = await Promise.all([api.getEvent(eventId), api.listRecipes()]);
        let client: Client | null = null;
        try {
          client = await api.getClient(event.clientId);
        } catch {
          client = null;
        }
        if (!alive) return;
        setSheet(buildDaySheet(toSource(event, client, recipes)));
      } catch (err) {
        if (alive) setError(err instanceof Error ? err.message : "No se pudo cargar la hoja.");
      }
    })();
    return () => {
      alive = false;
    };
  }, [allowed, id]);

  if (!allowed) {
    return (
      <div className="print-page day-sheet">
        <p>Tu rol no puede ver la hoja del día.</p>
        <Link className="btn" to="/eventos">
          Volver a eventos
        </Link>
      </div>
    );
  }

  if (error) {
    return (
      <div className="error-box" style={{ margin: 24 }}>
        {error}
      </div>
    );
  }
  if (!sheet) return <div className="loading">Cargando la hoja del día…</div>;

  const eventId = Number(id);

  return (
    <div className="print-page day-sheet">
      <div className="print-actions">
        <button type="button" className="btn primary" onClick={() => window.print()}>
          Imprimir
        </button>
        <Link className="btn" to={`/eventos/${eventId}`}>
          Volver al evento
        </Link>
      </div>

      <header className="day-sheet-head">
        <p className="day-sheet-kicker">Hoja del día</p>
        <h1>{sheet.title}</h1>
        <p className="day-sheet-date">{sheet.date}</p>
        <p className="day-sheet-lead">Para cocina y montaje. Sin precios.</p>
      </header>

      <dl className="day-sheet-facts">
        <Fact label="Montaje" value={sheet.setupTime} />
        <Fact label="Servicio" value={sheet.serviceTime} />
        <Fact label="Término" value={sheet.endTime} />
        <Fact label="Asistentes" value={sheet.attendees} />
        <Fact label="Lugar" value={sheet.place} />
        <Fact label="Contacto en el recinto" value={sheet.venueContact} />
        <Fact label="Teléfono del recinto" value={sheet.venuePhone} />
        <Fact label="Cliente" value={sheet.clientName} />
        <Fact label="Empresa" value={sheet.clientCompany} />
        <Fact label="Teléfono" value={sheet.clientPhone} />
        <Fact label="Correo" value={sheet.clientEmail} />
      </dl>

      <section
        className={sheet.hasDietaryAlert ? "day-sheet-alert" : "day-sheet-block"}
        aria-label="Dietas y alergias"
      >
        <h2>Dietas y alergias</h2>
        {sheet.dietaryLabels.length ? (
          <ul className="day-sheet-tags">
            {sheet.dietaryLabels.map((label) => (
              <li key={label}>{label}</li>
            ))}
          </ul>
        ) : null}
        <p className="day-sheet-note">{sheet.dietaryNotes}</p>
      </section>

      <section className="day-sheet-block">
        <h2>Menú</h2>
        {sheet.services.length === 0 ? <p>{DAY_SHEET_EMPTY}</p> : null}
        {sheet.services.map((service) => (
          <div key={service.serviceType}>
            <h3 className="day-sheet-service">{service.label}</h3>
            {service.dishes.map((dish, index) => (
              <article key={`${service.serviceType}-${index}`} className="day-sheet-dish">
                <h4>
                  {dish.name}{" "}
                  <span className="day-sheet-portions">
                    ·{" "}
                    {dish.portionsLabel === DAY_SHEET_EMPTY
                      ? "Porciones: —"
                      : `${dish.portionsLabel} ${dish.portionsLabel === "1" ? "porción" : "porciones"}`}
                  </span>
                </h4>
                {dish.conflicts.length ? (
                  <p className="day-sheet-conflict">Ojo: no cuadra con {dish.conflicts.join(", ")}</p>
                ) : null}
                {dish.missingRecipe ? <p>La receta no está en el catálogo.</p> : null}
                {dish.lines.length ? (
                  <ul className="day-sheet-lines">
                    {dish.lines.map((line) => (
                      <li key={`${line.name}-${line.unit}`}>
                        <strong>
                          {line.quantity} {line.unit}
                        </strong>{" "}
                        {line.name}
                      </li>
                    ))}
                  </ul>
                ) : dish.missingRecipe || dish.portionsLabel === DAY_SHEET_EMPTY ? null : (
                  <p>Esta receta no tiene ingredientes.</p>
                )}
                {dish.instructions !== DAY_SHEET_EMPTY ? (
                  <p className="day-sheet-instructions">{dish.instructions}</p>
                ) : null}
              </article>
            ))}
          </div>
        ))}
      </section>

      <section className="day-sheet-block">
        <h2>Packing</h2>
        {sheet.packing.length === 0 ? (
          <p>{DAY_SHEET_EMPTY}</p>
        ) : (
          <ul className="day-sheet-check">
            {sheet.packing.map((item) => (
              <li key={item.id}>
                <span className="day-sheet-box" aria-hidden="true">
                  {item.packed ? "☑" : "☐"}
                </span>
                <span>
                  <span className="sr-only">{item.packed ? "Listo. " : "Pendiente. "}</span>
                  {item.quantity} × {item.label}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="day-sheet-block">
        <h2>Personal</h2>
        {sheet.staff.length === 0 ? (
          <p>{DAY_SHEET_EMPTY}</p>
        ) : (
          <ul className="day-sheet-people">
            {sheet.staff.map((person) => (
              <li key={person.id}>
                <strong>{person.name}</strong>
                <span> · {person.role}</span>
                {person.notes !== DAY_SHEET_EMPTY ? <span> · {person.notes}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="day-sheet-block">
        <h2>Notas</h2>
        <p className="day-sheet-note">{sheet.notes}</p>
      </section>
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
