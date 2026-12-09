/** Datos de prueba. No son registros reales. */
import { describe, expect, it } from "vitest";
import { buildWeekAgenda, type WeekAgendaEventInput, type WeekAgendaQuoteInput } from "./weekAgenda";

const now = new Date(2026, 11, 2, 15, 0, 0, 0);

function iso(year: number, month: number, day: number, hour = 12, minute = 0): string {
  return new Date(year, month - 1, day, hour, minute, 0, 0).toISOString();
}

function event(overrides: Partial<WeekAgendaEventInput> = {}): WeekAgendaEventInput {
  return {
    id: 1,
    title: "Almuerzo",
    eventDate: iso(2026, 12, 4, 13, 0),
    clientName: "Cliente Norte",
    portions: 40,
    status: "confirmado",
    shopping: "done",
    ...overrides,
  };
}

function quote(overrides: Partial<WeekAgendaQuoteInput> = {}): WeekAgendaQuoteInput {
  return {
    id: 10,
    eventId: 1,
    quoteNumber: "C-10",
    clientName: "Cliente Norte",
    eventTitle: "Almuerzo",
    status: "aceptada",
    total: 150000,
    payments: [],
    ...overrides,
  };
}

describe("agenda de 7 días", () => {
  it("no inventa filas cuando no hay datos", () => {
    expect(buildWeekAgenda({ now, events: [], orders: [], quotes: [] })).toEqual({
      events: [],
      purchases: [],
      balances: [],
    });
  });

  it("incluye desde hoy y deja fuera el borde exacto de los 7 días", () => {
    const agenda = buildWeekAgenda({
      now,
      orders: [],
      quotes: [],
      events: [
        event({ id: 1, title: "Hoy temprano", eventDate: iso(2026, 12, 2, 8, 0) }),
        event({ id: 2, title: "Inicio del día", eventDate: iso(2026, 12, 2, 0, 0) }),
        event({ id: 3, title: "Último momento", eventDate: iso(2026, 12, 8, 23, 59) }),
        event({ id: 4, title: "Día calendario", eventDate: "2026-12-08" }),
        event({ id: 5, title: "Ayer", eventDate: iso(2026, 12, 1, 23, 59) }),
        event({ id: 6, title: "Borde", eventDate: iso(2026, 12, 9, 0, 0) }),
        event({ id: 7, title: "Día 8", eventDate: "2026-12-09" }),
        event({ id: 8, title: "Dentro de 168 h pero día 8", eventDate: iso(2026, 12, 9, 10, 0) }),
      ],
    });

    expect(agenda.events.map((row) => row.id)).toEqual([2, 1, 4, 3]);
    expect(agenda.events.find((row) => row.id === 1)?.portions).toBe(40);
  });

  it("excluye eventos sin fecha o con fecha inválida", () => {
    const agenda = buildWeekAgenda({
      now,
      orders: [],
      quotes: [],
      events: [
        event({ id: 1, eventDate: null }),
        event({ id: 2, eventDate: undefined }),
        event({ id: 3, eventDate: "" }),
        event({ id: 4, eventDate: "   " }),
        event({ id: 5, eventDate: "sin-fecha" }),
        event({ id: 6, eventDate: "2026-13-40" }),
        event({ id: 7, title: "Con fecha", eventDate: iso(2026, 12, 3, 19, 0), portions: 12, status: "cotizado" }),
      ],
    });

    expect(agenda.events).toEqual([
      {
        id: 7,
        title: "Con fecha",
        eventDate: iso(2026, 12, 3, 19, 0),
        clientName: "Cliente Norte",
        portions: 12,
        status: "cotizado",
      },
    ]);
    expect(agenda.purchases).toEqual([]);
    expect(agenda.balances).toEqual([]);
  });

  it("el saldo sin abonos es el total cotizado", () => {
    const agenda = buildWeekAgenda({
      now,
      orders: [],
      events: [event({ id: 1 })],
      quotes: [quote({ id: 10, eventId: 1, total: 150000, payments: [], depositAmount: 0 })],
    });

    expect(agenda.balances).toEqual([
      expect.objectContaining({
        quoteId: 10,
        eventId: 1,
        quotedTotal: 150000,
        paid: 0,
        balance: 150000,
      }),
    ]);
  });

  it("el saldo con abonos resta los pagos y omite lo ya saldado", () => {
    const agenda = buildWeekAgenda({
      now,
      orders: [],
      events: [
        event({ id: 1, eventDate: iso(2026, 12, 4, 13, 0) }),
        event({ id: 2, eventDate: iso(2026, 12, 20, 13, 0) }),
        event({ id: 3, eventDate: null }),
      ],
      quotes: [
        quote({
          id: 10,
          eventId: 1,
          total: 150000,
          payments: [{ amount: 50000 }, { amount: 20000 }],
        }),
        quote({
          id: 11,
          eventId: 1,
          quoteNumber: "C-11",
          total: 80000,
          payments: [{ amount: 80000 }],
          status: "enviada",
        }),
        quote({ id: 12, eventId: 2, total: 90000, payments: [] }),
        quote({ id: 13, eventId: 3, total: 40000, payments: [] }),
        quote({ id: 14, eventId: 1, total: 70000, payments: [], status: "borrador" }),
        quote({ id: 15, eventId: 1, total: 70000, payments: [], status: "rechazada" }),
      ],
    });

    expect(agenda.balances.map((row) => row.quoteId)).toEqual([10]);
    expect(agenda.balances[0]).toMatchObject({
      quotedTotal: 150000,
      paid: 70000,
      balance: 80000,
    });
  });

  it("usa el anticipo cuando no viene la lista de abonos", () => {
    const agenda = buildWeekAgenda({
      now,
      orders: [],
      events: [event({ id: 1 })],
      quotes: [quote({ id: 10, payments: undefined, depositAmount: 40000, total: 100000 })],
    });

    expect(agenda.balances[0]).toMatchObject({ paid: 40000, balance: 60000, quotedTotal: 100000 });
  });

  it("lista compras abiertas solo de los eventos de la ventana", () => {
    const agenda = buildWeekAgenda({
      now,
      events: [
        event({ id: 1, shopping: "pending", eventDate: iso(2026, 12, 5, 12, 0) }),
        event({ id: 2, shopping: "done", eventDate: iso(2026, 12, 6, 12, 0) }),
        event({ id: 3, shopping: "partial", eventDate: iso(2026, 12, 20, 12, 0) }),
      ],
      orders: [
        { id: 5, eventId: 1, status: "enviada", supplierName: "Verdulería", eventTitle: null, itemCount: 3 },
        { id: 6, eventId: 1, status: "recibida", supplierName: "Pan", eventTitle: null, itemCount: 1 },
        { id: 7, eventId: 2, status: "borrador", supplierName: "Abarrotes", eventTitle: "Cena", itemCount: 2 },
        { id: 8, eventId: 3, status: "enviada", supplierName: "Lejos", eventTitle: null, itemCount: 4 },
        { id: 9, eventId: null, status: "enviada", supplierName: "Suelto", eventTitle: null, itemCount: 1 },
      ],
      quotes: [],
    });

    expect(agenda.purchases.map((row) => row.key)).toEqual(["lista:1", "orden:5", "orden:7"]);
    expect(agenda.purchases[0]).toMatchObject({ kind: "lista", statusLabel: "Lista sin marcar", eventId: 1 });
    expect(agenda.purchases[1]).toMatchObject({
      kind: "orden",
      supplierName: "Verdulería",
      itemCount: 3,
      statusLabel: "Enviada",
    });
    expect(agenda.purchases[2]).toMatchObject({ eventId: 2, eventTitle: "Cena", statusLabel: "Borrador" });
  });

  it("omite los saldos por cobrar cuando el rol no ve finanzas", () => {
    const agenda = buildWeekAgenda({
      now,
      includeBalances: false,
      events: [event({ id: 1 })],
      orders: [],
      quotes: [quote({ id: 10, eventId: 1, total: 150000, payments: [] })],
    });

    expect(agenda.events).toHaveLength(1);
    expect(agenda.balances).toEqual([]);
  });
});
