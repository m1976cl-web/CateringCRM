import { describe, expect, it } from "vitest";
import {
  buildClientQuoteDocument,
  clientQuotePaid,
  clientQuoteTotals,
  formatClp,
  formatQuoteDateTime,
  formatQuoteDay,
  quoteWhatsappHref,
  whatsappQuoteMessage,
} from "./quoteClientShare";

describe("totales y saldo para el cliente", () => {
  it("suma el neto, el IVA y los abonos, y deja el saldo", () => {
    const paid = clientQuotePaid({
      payments: [{ amount: 10000 }, { amount: 5000.4 }],
    });
    expect(paid).toBe(15000);

    const totals = clientQuoteTotals(25500, paid, { addIva: true, ivaRate: 19 });
    expect(totals).toEqual({
      net: 25500,
      iva: 4845,
      total: 30345,
      addIva: true,
      ivaRate: 19,
      deposit: 15000,
      balance: 15345,
    });
    expect(totals).not.toHaveProperty("margin");
    expect(totals).not.toHaveProperty("foodCost");
  });

  it("sin IVA el total es el neto y el abono no supera el total", () => {
    expect(clientQuoteTotals(10000, 25000, { addIva: false, ivaRate: 19 })).toEqual({
      net: 10000,
      iva: 0,
      total: 10000,
      addIva: false,
      ivaRate: 19,
      deposit: 10000,
      balance: 0,
    });
  });

  it("sin abonos detallados usa el anticipo guardado", () => {
    expect(clientQuotePaid({ depositAmount: 8000.6 })).toBe(8001);
    expect(clientQuotePaid({ payments: [], depositAmount: 8000 })).toBe(8000);
    expect(clientQuotePaid({ payments: [], depositAmount: null })).toBe(0);
  });

  it("arma la vista con ítems, vigencia y versión, y no inventa lo que falta", () => {
    const doc = buildClientQuoteDocument({
      id: 4,
      quoteNumber: null,
      quoteDate: "",
      version: 2,
      validUntil: "2026-12-20",
      items: [
        { description: "Cena", quantity: 2, unitPrice: 10000 },
        { description: "", quantity: null, unitPrice: null },
      ],
      total: 20000,
      payments: [{ amount: 5000, paidAt: "2026-12-02T21:00:00.000Z", method: "transferencia" }],
      depositAmount: 99999,
      eventTitle: "Cena de gala",
      eventDate: "2026-12-02T21:00:00.000Z",
      location: "",
      attendees: 40,
      clientName: "Ana Pérez",
      clientCompany: null,
      clientPhone: null,
      clientEmail: "",
      companyName: "",
      companyPhone: "",
      conditions: "",
      addIva: false,
    });

    expect(doc.companyName).toBeNull();
    expect(doc.companyMeta).toBeNull();
    expect(doc.quoteNumberLabel).toBe("#4");
    expect(doc.quoteDateLabel).toBe("—");
    expect(doc.versionLabel).toBe("2");
    expect(doc.validUntilLabel).toBe("20 dic 2026");
    expect(doc.eventDateLabel).toBe("02 dic 2026, 06:00 p. m.");
    expect(formatQuoteDateTime("2026-12-02T21:00:00.000Z")).toBe(doc.eventDateLabel);
    expect(formatQuoteDay("2026-12-20")).toBe("20 dic 2026");
    expect(doc.locationLabel).toBe("—");
    expect(doc.attendeesLabel).toBe("40 asistentes");
    expect(doc.clientCompany).toBe("—");
    expect(doc.clientPhone).toBe("—");
    expect(doc.lines[0]).toMatchObject({
      description: "Cena",
      quantityLabel: "2",
      unitPrice: 10000,
      subtotal: 20000,
    });
    expect(doc.lines[1]).toMatchObject({
      description: "—",
      quantityLabel: "—",
      unitPrice: null,
      subtotal: null,
    });
    expect(doc.totals).toMatchObject({ total: 20000, deposit: 5000, balance: 15000 });
    expect(doc.notes).toBeNull();
    expect(doc.conditions).toBeNull();
  });

  it("no inventa la vigencia si no está guardada", () => {
    const doc = buildClientQuoteDocument({
      quoteDate: "2026-01-01T15:00:00.000Z",
      validUntil: null,
      version: null,
      attendees: null,
      eventDate: "no-es-fecha",
    });
    expect(doc.validUntilLabel).toBeNull();
    expect(doc.versionLabel).toBe("—");
    expect(doc.attendeesLabel).toBe("—");
    expect(doc.eventDateLabel).toBe("—");
    expect(doc.eventTitle).toBe("—");
  });
});

describe("mensaje de WhatsApp", () => {
  it("codifica el texto y usa pesos chilenos", () => {
    const text = whatsappQuoteMessage({
      clientName: "Ñuñoa",
      companyName: "",
      eventTitle: "Cena & baile",
      eventDateLabel: "02 dic 2026, 06:00 p. m.",
      total: 1500000,
      balance: 500000,
      publicUrl: "https://ejemplo.test/app/#/p/abc def",
    });

    expect(text).toBe(
      [
        "Hola Ñuñoa,",
        "",
        "Te envío la cotización para el evento Cena & baile (02 dic 2026, 06:00 p. m.).",
        "",
        `Total: ${formatClp(1500000)}`,
        `Saldo pendiente: ${formatClp(500000)}`,
        "",
        "https://ejemplo.test/app/#/p/abc def",
      ].join("\n"),
    );
    expect(formatClp(1500000)).toBe("$1.500.000");
    expect(formatClp(500000)).toBe("$500.000");
    expect(text).toContain("Total: $1.500.000");
    expect(text).toContain("Saldo pendiente: $500.000");

    const url = quoteWhatsappHref("9 1234 5678", text);
    const prefix = "https://wa.me/56912345678?text=";
    expect(url.startsWith(prefix)).toBe(true);
    const encoded = url.slice(prefix.length);
    expect(encoded).toBe(encodeURIComponent(text));
    expect(encoded).not.toMatch(/\s/);
    expect(encoded).toContain("%0A");
    expect(encoded).toContain("%26");
    expect(encoded).toContain("%C3%91");
    expect(encoded).toContain(encodeURIComponent(formatClp(1500000)));
    expect(decodeURIComponent(encoded)).toBe(text);
  });

  it("abre WhatsApp sin número si el teléfono no está", () => {
    const text = whatsappQuoteMessage({
      clientName: "—",
      eventTitle: "",
      eventDateLabel: null,
      total: 0,
      balance: 0,
      publicUrl: "  ",
    });
    expect(text.startsWith("Hola,")).toBe(true);
    expect(text).toContain("evento — (—).");
    expect(text).not.toContain("http");
    expect(quoteWhatsappHref("", text)).toBe(`https://wa.me/?text=${encodeURIComponent(text)}`);
    expect(quoteWhatsappHref(null, text)).toBe(`https://wa.me/?text=${encodeURIComponent(text)}`);
    expect(quoteWhatsappHref("123", text)).toBe(`https://wa.me/?text=${encodeURIComponent(text)}`);
  });

  it("incluye el nombre de la empresa solo si está guardado", () => {
    const text = whatsappQuoteMessage({
      clientName: "Ana",
      companyName: "Mesa Norte",
      eventTitle: "Almuerzo",
      eventDateLabel: "20 dic 2026",
      total: 1000,
      balance: 1000,
    });
    expect(text).toContain("Te envío la cotización de Mesa Norte para el evento Almuerzo");
  });
});

describe("margen fuera de la vista del cliente", () => {
  it("no copia margen ni costo interno a la cotización ni al mensaje", () => {
    const doc = buildClientQuoteDocument({
      quoteNumber: "COT-2026-004",
      version: 1,
      items: [{ description: "Servicio", quantity: 1, unitPrice: 100000 }],
      total: 100000,
      foodCost: 123456,
      margin: 55000,
      notes: "Servicio en el jardín\nCosto ingredientes estimado: $123.456\nIncluye postre",
      conditions: "Precio sujeto a cambios de menú.\nMargen interno 40%",
      payments: [{ amount: 20000, method: "efectivo", notes: "Margen no va acá" }],
      addIva: false,
      clientName: "Ana",
      eventTitle: "Cena",
      eventDate: "2026-12-02T21:00:00.000Z",
    });

    expect(doc.notes).toBe("Servicio en el jardín\nIncluye postre");
    expect(doc.conditions).toBe("Precio sujeto a cambios de menú.");
    expect(doc.payments[0]?.notes).toBeNull();
    expect(doc.totals).toMatchObject({ total: 100000, deposit: 20000, balance: 80000 });

    const blob = JSON.stringify(doc).toLowerCase();
    expect(blob).not.toMatch(/margen|foodcost|costo ingredientes|123\.456|123456/);
    expect(doc).not.toHaveProperty("margin");
    expect(doc).not.toHaveProperty("foodCost");

    const text = whatsappQuoteMessage({
      clientName: "Ana",
      eventTitle: "Cena",
      eventDateLabel: doc.eventDateLabel,
      total: doc.totals.total,
      balance: doc.totals.balance,
      publicUrl: "https://ejemplo.test/app/#/p/token",
    });
    expect(text.toLowerCase()).not.toMatch(/margen|costo|123456|123\.456/);
    expect(text).toContain("Total: $100.000");
    expect(text).toContain("Saldo pendiente: $80.000");
    expect(text).toContain("https://ejemplo.test/app/#/p/token");
  });
});
