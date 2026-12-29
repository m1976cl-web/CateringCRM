/** Datos de prueba. No son registros reales. */
import { describe, expect, it } from "vitest";
import {
  buildShoppingShare,
  groupShoppingBySupplier,
  NO_SUPPLIER_LABEL,
  shoppingShareText,
  shoppingSheetHasItems,
  shoppingWhatsappHref,
  SHOPPING_SHARE_EMPTY,
  supplierSharePhone,
  type ShoppingShareItem,
} from "./shoppingShare";

const priced: ShoppingShareItem[] = [
  {
    name: "Ají",
    quantity: 2,
    unit: "kg",
    supplierId: 2,
    supplierName: "TEST Molino",
    unitPrice: 987654,
    purchased: true,
  },
  {
    name: "Sal",
    quantity: 10,
    unit: "g",
    supplierId: null,
    supplierName: "TEST Huerta",
    unitPrice: 50,
    purchased: false,
  },
  {
    name: "Aceite",
    quantity: 1.5,
    unit: "L",
    supplierId: 1,
    supplierName: "TEST Almacén",
    unitPrice: 4000,
  },
  {
    name: "Harina",
    quantity: 1,
    unit: "kg",
    supplierId: 2,
    supplierName: "TEST Molino",
    unitPrice: 2000,
  },
  {
    name: "Limón",
    quantity: 4,
    unit: "unidad",
    supplierId: null,
    supplierName: null,
  },
];

describe("groupShoppingBySupplier", () => {
  it("agrupa por proveedor y deja sin proveedor en «Sin proveedor»", () => {
    expect(groupShoppingBySupplier(priced)).toEqual([
      {
        supplierId: null,
        name: NO_SUPPLIER_LABEL,
        lines: [
          { name: "Limón", quantityLabel: "4", unit: "unidad" },
          { name: "Sal", quantityLabel: "10", unit: "g" },
        ],
      },
      {
        supplierId: 1,
        name: "TEST Almacén",
        lines: [{ name: "Aceite", quantityLabel: "1.5", unit: "L" }],
      },
      {
        supplierId: 2,
        name: "TEST Molino",
        lines: [
          { name: "Ají", quantityLabel: "2", unit: "kg" },
          { name: "Harina", quantityLabel: "1", unit: "kg" },
        ],
      },
    ]);
  });

  it("fusiona el mismo proveedor y no usa un nombre suelto como proveedor", () => {
    const groups = groupShoppingBySupplier([
      { name: "Sal", quantity: 1, unit: "g", supplierId: 3, supplierName: "  TEST Verde  " },
      { name: "Azúcar", quantity: 2, unit: "kg", supplierId: 3, supplierName: "TEST Verde" },
      { name: "Agua", quantity: 1, unit: "L", supplierId: null, supplierName: "TEST Huerta" },
    ]);

    expect(groups).toEqual([
      {
        supplierId: null,
        name: NO_SUPPLIER_LABEL,
        lines: [{ name: "Agua", quantityLabel: "1", unit: "L" }],
      },
      {
        supplierId: 3,
        name: "TEST Verde",
        lines: [
          { name: "Azúcar", quantityLabel: "2", unit: "kg" },
          { name: "Sal", quantityLabel: "1", unit: "g" },
        ],
      },
    ]);
    expect(groups.map((group) => group.name)).not.toContain("TEST Huerta");
  });

  it("deja la cantidad y la unidad vacías como «—» si no son un dato usable", () => {
    expect(
      groupShoppingBySupplier([{ name: "Hielo", quantity: Number.NaN, unit: "  ", supplierId: null }]),
    ).toEqual([
      {
        supplierId: null,
        name: NO_SUPPLIER_LABEL,
        lines: [{ name: "Hielo", quantityLabel: "—", unit: "—" }],
      },
    ]);
  });
});

describe("lista vacía", () => {
  it("dice que no hay ítems y no inventa líneas", () => {
    const sheet = buildShoppingShare({ title: "Cena de prueba", items: [] });
    expect(sheet).toEqual({
      title: "Cena de prueba",
      empty: true,
      emptyLabel: SHOPPING_SHARE_EMPTY,
      groups: [],
    });

    const text = shoppingShareText({ title: "Cena de prueba", items: [] });
    expect(text).toBe(["Lista de compras", "Cena de prueba", "", SHOPPING_SHARE_EMPTY].join("\n"));
    expect(text).not.toMatch(/kg|unidad|proveedor/i);

    const unnamed = buildShoppingShare({
      title: "   ",
      items: [{ name: "  ", quantity: 3, unit: "kg", supplierName: "TEST Molino", unitPrice: 10 }],
    });
    expect(unnamed.empty).toBe(true);
    expect(unnamed.groups).toEqual([]);
    expect(shoppingShareText({ items: null })).toBe(["Lista de compras", "", SHOPPING_SHARE_EMPTY].join("\n"));
  });
});

describe("acciones según haya ítems", () => {
  it("solo habilita enviar/imprimir cuando la hoja tiene ítems", () => {
    expect(shoppingSheetHasItems(null)).toBe(false);
    expect(shoppingSheetHasItems(undefined)).toBe(false);
    expect(shoppingSheetHasItems(buildShoppingShare({ title: "Cena", items: [] }))).toBe(false);
    expect(
      shoppingSheetHasItems(
        buildShoppingShare({ title: "Cena", items: [{ name: "  ", quantity: 1, unit: "kg" }] }),
      ),
    ).toBe(false);
    expect(shoppingSheetHasItems(buildShoppingShare({ title: "Cena", items: priced }))).toBe(true);
  });
});

describe("mensaje y link de WhatsApp", () => {
  const input = { title: "Cena & Ñam", items: priced };

  it("arma el texto agrupado sin precios ni marcas de comprado", () => {
    const text = shoppingShareText(input);
    expect(text).toBe(
      [
        "Lista de compras",
        "Cena & Ñam",
        "",
        NO_SUPPLIER_LABEL,
        "4 unidad Limón",
        "10 g Sal",
        "",
        "TEST Almacén",
        "1.5 L Aceite",
        "",
        "TEST Molino",
        "2 kg Ají",
        "1 kg Harina",
      ].join("\n"),
    );
    expect(text).not.toMatch(/987654|4000|2000|margen|precio|\$|☑|☐|purchased|unitPrice/);

    const sheet = buildShoppingShare(input);
    expect(JSON.stringify(sheet)).not.toMatch(/987654|4000|2000|margen|unitPrice|purchased/);
    expect(sheet.groups.every((group) => group.lines.every((line) => Object.keys(line).sort().join() === "name,quantityLabel,unit"))).toBe(true);
  });

  it("el texto de un proveedor no incluye el resto", () => {
    const molino = shoppingShareText(input, { supplierId: 2 });
    expect(molino).toContain("TEST Molino");
    expect(molino).toContain("2 kg Ají");
    expect(molino).not.toContain("Aceite");
    expect(molino).not.toContain(NO_SUPPLIER_LABEL);
    expect(molino).not.toContain("Limón");

    const none = shoppingShareText(input, { supplierId: null });
    expect(none).toContain(NO_SUPPLIER_LABEL);
    expect(none).toContain("10 g Sal");
    expect(none).toContain("4 unidad Limón");
    expect(none).not.toContain("TEST Molino");
    expect(none).not.toContain("Ají");

    expect(shoppingShareText(input, { supplierId: 99 })).toBe(
      ["Lista de compras", "Cena & Ñam", "", SHOPPING_SHARE_EMPTY].join("\n"),
    );
  });

  it("codifica el texto en wa.me y omite el número si no hay teléfono usable", () => {
    const text = shoppingShareText(input);
    const withPhone = shoppingWhatsappHref("+56 9 8765 4321", text);
    const prefix = "https://wa.me/56987654321?text=";
    expect(withPhone.startsWith(prefix)).toBe(true);
    const encoded = withPhone.slice(prefix.length);
    expect(encoded).toBe(encodeURIComponent(text));
    expect(encoded).not.toMatch(/[\s&]/);
    expect(encoded).toContain("%0A");
    expect(encoded).toContain("%26");
    expect(encoded).toContain("%C3%91");
    expect(decodeURIComponent(encoded)).toBe(text);

    const open = `https://wa.me/?text=${encodeURIComponent(text)}`;
    expect(shoppingWhatsappHref(null, text)).toBe(open);
    expect(shoppingWhatsappHref("", text)).toBe(open);
    expect(shoppingWhatsappHref("   ", text)).toBe(open);
    expect(shoppingWhatsappHref("123", text)).toBe(open);
    expect(open).not.toMatch(/wa\.me\/\d/);
  });

  it("usa el teléfono guardado del proveedor y no inventa uno", () => {
    const suppliers = [
      { id: 2, phone: " +56 9 8765 4321 " },
      { id: 1, phone: "  " },
      { id: 4, phone: null },
    ];
    expect(supplierSharePhone(suppliers, 2)).toBe("+56 9 8765 4321");
    expect(supplierSharePhone(suppliers, 1)).toBeNull();
    expect(supplierSharePhone(suppliers, 4)).toBeNull();
    expect(supplierSharePhone(suppliers, null)).toBeNull();
    expect(supplierSharePhone(suppliers, 99)).toBeNull();

    const text = shoppingShareText(input, { supplierId: 2 });
    expect(shoppingWhatsappHref(supplierSharePhone(suppliers, 2), text)).toMatch(
      /^https:\/\/wa\.me\/56987654321\?text=/,
    );
    expect(shoppingWhatsappHref(supplierSharePhone(suppliers, null), text)).toBe(
      `https://wa.me/?text=${encodeURIComponent(text)}`,
    );
  });
});
