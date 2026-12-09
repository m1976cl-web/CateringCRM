/** Datos de prueba. No son registros reales. */
import { describe, expect, it } from "vitest";
import {
  buildEventsReportCsv,
  buildFinancialReport,
  buildMonthlyReportCsv,
  csvCell,
  defaultReportRange,
  presetReportRange,
} from "./reports";

describe("rangos de reporte", () => {
  it("calcula el mes actual, mes anterior y últimos 90 días", () => {
    const now = new Date(2026, 11, 8, 12, 0, 0);
    expect(defaultReportRange(now)).toEqual({ start: "2026-12-01", end: "2026-12-31" });
    expect(presetReportRange("prev_month", now)).toEqual({ start: "2026-11-01", end: "2026-11-30" });
    expect(presetReportRange("last_90", now)).toEqual({ start: "2026-09-10", end: "2026-12-08" });
    expect(presetReportRange("this_year", now)).toEqual({ start: "2026-01-01", end: "2026-12-31" });
  });
});

describe("buildFinancialReport", () => {
  it("consolida ventas, cobros mensuales, costos reales, rankings y variación de precios", () => {
    const report = buildFinancialReport({
      startDate: "2026-11-01",
      endDate: "2026-12-31",
      events: [
        {
          id: 1,
          clientId: 10,
          clientName: "Cliente Alfa",
          title: "Almuerzo Noviembre",
          eventDate: "2026-11-15T13:00:00.000Z",
          status: "realizado",
          attendees: 30,
          estimatedCost: 400000,
          expenses: [{ amount: 30000 }],
          recipes: [{ recipeId: 100, portions: 30 }],
        },
        {
          id: 2,
          clientId: 10,
          clientName: "Cliente Alfa",
          title: "Cena Diciembre",
          eventDate: "2026-12-10T20:00:00.000Z",
          status: "confirmado",
          attendees: 50,
          estimatedCost: 700000,
          expenses: [{ amount: 50000 }],
          recipes: [{ recipeId: 100, portions: 50 }],
        },
        {
          id: 3,
          clientId: 20,
          clientName: "Cliente Beta",
          title: "Cancelado",
          eventDate: "2026-12-12T12:00:00.000Z",
          status: "cancelado",
          attendees: 20,
          estimatedCost: 200000,
          expenses: [{ amount: 99999 }],
          recipes: [],
        },
      ],
      quotes: [
        {
          id: 11,
          eventId: 1,
          quoteNumber: "C-11",
          quoteDate: "2026-11-05T10:00:00.000Z",
          status: "aceptada",
          grandTotal: 500000,
          payments: [
            { amount: 200000, paidAt: "2026-11-06T12:00:00.000Z" },
            { amount: 300000, paidAt: "2026-12-01T12:00:00.000Z" },
          ],
        },
        {
          id: 12,
          eventId: 2,
          quoteNumber: "C-12",
          quoteDate: "2026-12-02T10:00:00.000Z",
          status: "aceptada",
          grandTotal: 800000,
          payments: [{ amount: 400000, paidAt: "2026-12-03T12:00:00.000Z" }],
        },
        {
          id: 13,
          eventId: 3,
          quoteNumber: "C-13",
          quoteDate: "2026-12-04T10:00:00.000Z",
          status: "rechazada",
          grandTotal: 250000,
          payments: [],
        },
      ],
      orders: [
        {
          id: 50,
          eventId: 1,
          status: "recibida",
          invoiceTotal: 140000,
          items: [{ receivedQty: 10, unitPrice: 12000 }],
        },
        {
          id: 51,
          eventId: 2,
          status: "recibida",
          invoiceTotal: 200000,
          items: [{ receivedQty: 15, unitPrice: 12000 }],
        },
      ],
      recipes: [
        {
          id: 100,
          name: "Plateada al horno",
          yieldPortions: 10,
          ingredients: [{ ingredientId: 1, name: "Carne", unit: "kg", quantity: 3 }],
        },
      ],
      ingredients: [
        {
          id: 1,
          name: "Carne",
          unit: "kg",
          supplierId: 5,
          supplierName: "Carnes Sur",
          unitPrice: 12000,
          priceHistory: [
            { id: 1, unitPrice: 10000, recordedAt: "2026-10-01T00:00:00.000Z" },
            { id: 2, unitPrice: 12000, recordedAt: "2026-12-01T00:00:00.000Z" },
          ],
        },
      ],
    });

    expect(report.summary).toMatchObject({
      eventsCount: 2,
      acceptedRevenue: 1300000,
      paid: 900000,
      balance: 400000,
      actualFood: 300000,
      otherCosts: 80000,
      actualCost: 380000,
      margin: 920000,
      invoiced: 340000,
    });
    expect(report.quotes).toEqual({
      totalCount: 3,
      decidedOrSentCount: 3,
      acceptedCount: 2,
      rejectedCount: 1,
      pendingCount: 0,
      conversionRatePct: 66.7,
      quotedAmount: 1550000,
    });
    expect(report.monthly).toEqual([
      {
        monthKey: "2026-11",
        monthLabel: "nov 2026",
        eventsCount: 1,
        acceptedRevenue: 500000,
        collected: 200000,
        purchasesCost: 120000,
        otherExpenses: 30000,
        margin: 350000,
      },
      {
        monthKey: "2026-12",
        monthLabel: "dic 2026",
        eventsCount: 1,
        acceptedRevenue: 800000,
        collected: 700000,
        purchasesCost: 180000,
        otherExpenses: 50000,
        margin: 570000,
      },
    ]);
    expect(report.topClients[0]).toMatchObject({
      clientName: "Cliente Alfa",
      eventsCount: 2,
      acceptedRevenue: 1300000,
      balance: 400000,
      margin: 920000,
    });
    expect(report.topRecipes).toEqual([
      { recipeId: 100, name: "Plateada al horno", eventsCount: 2, totalPortions: 80 },
    ]);
    expect(report.priceChanges).toEqual([
      {
        ingredientId: 1,
        name: "Carne",
        unit: "kg",
        supplierName: "Carnes Sur",
        previousPrice: 10000,
        currentPrice: 12000,
        delta: 2000,
        deltaPct: 20,
        recordedAt: "2026-12-01T00:00:00.000Z",
      },
    ]);
  });
});

describe("exportación CSV", () => {
  it("neutraliza fórmulas peligrosas y agrega BOM UTF-8", () => {
    expect(csvCell("=CMD()")).toBe("'=CMD()");
    expect(csvCell("Texto; con; punto y coma")).toBe('"Texto; con; punto y coma"');
    const csv = buildEventsReportCsv([
      {
        eventId: 1,
        title: "Cena",
        eventDate: "2026-12-10T20:00:00.000Z",
        clientId: 1,
        clientName: "Empresa",
        status: "confirmado",
        attendees: 40,
        acceptedRevenue: 500000,
        revenue: 500000,
        revenueSource: "aceptada",
        paid: 250000,
        balance: 250000,
        estimatedFood: 150000,
        actualFood: 140000,
        otherCosts: 20000,
        actualCost: 160000,
        margin: 340000,
        marginPct: 68,
        invoiced: 140000,
        openOrders: 0,
      },
    ]);
    expect(csv.startsWith("\uFEFFFecha;Evento;Cliente;")).toBe(true);
    expect(csv).toContain("2026-12-10;Cena;Empresa;confirmado;40;500000;250000;250000");

    const monthlyCsv = buildMonthlyReportCsv([
      {
        monthKey: "2026-12",
        monthLabel: "dic 2026",
        eventsCount: 1,
        acceptedRevenue: 500000,
        collected: 250000,
        purchasesCost: 140000,
        otherExpenses: 20000,
        margin: 340000,
      },
    ]);
    expect(monthlyCsv).toContain("dic 2026;1;500000;250000;140000;20000;340000");
  });
});
