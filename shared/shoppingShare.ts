import { whatsappPhoneUrl, whatsappTextUrl } from "./whatsapp";

export const NO_SUPPLIER_LABEL = "Sin proveedor";
export const SHOPPING_SHARE_EMPTY = "Esta lista no tiene ítems.";

export type ShoppingShareItem = {
  name?: string | null;
  quantity?: number | null;
  unit?: string | null;
  supplierId?: number | null;
  supplierName?: string | null;
  unitPrice?: number | null;
  purchased?: boolean;
};

export type ShoppingShareLine = {
  name: string;
  quantityLabel: string;
  unit: string;
};

export type ShoppingShareGroup = {
  supplierId: number | null;
  name: string;
  lines: ShoppingShareLine[];
};

export type ShoppingItemGroup<T extends ShoppingShareItem> = {
  supplierId: number | null;
  name: string;
  items: T[];
};

export type ShoppingShareSheet = {
  title: string;
  empty: boolean;
  emptyLabel: string;
  groups: ShoppingShareGroup[];
};

function present(value: string | null | undefined): string {
  return (value ?? "").replace(/\s+/g, " ").trim();
}

function supplierIdOf(item: ShoppingShareItem): number | null {
  return typeof item.supplierId === "number" && Number.isFinite(item.supplierId) ? item.supplierId : null;
}

function quantityLabel(value: number | null | undefined): string {
  if (typeof value !== "number" || !Number.isFinite(value)) return "—";
  return String(value);
}

/** Agrupa ítems reales por proveedor. Conserva los campos de cada ítem para la pantalla. */
export function groupShoppingItems<T extends ShoppingShareItem>(
  items: readonly T[],
): ShoppingItemGroup<T>[] {
  const map = new Map<string, ShoppingItemGroup<T>>();

  for (const item of items) {
    const name = present(item.name);
    if (!name) continue;
    const supplierId = supplierIdOf(item);
    const key = supplierId == null ? "none" : `id:${supplierId}`;
    const supplierName = present(item.supplierName);
    const label = supplierId == null ? NO_SUPPLIER_LABEL : supplierName || "—";
    const existing = map.get(key);
    if (existing) {
      if (existing.name === "—" && supplierName) existing.name = supplierName;
      existing.items.push(item);
    } else {
      map.set(key, { supplierId, name: label, items: [item] });
    }
  }

  for (const group of map.values()) {
    group.items.sort(
      (a, b) =>
        present(a.name).localeCompare(present(b.name), "es") ||
        present(a.unit).localeCompare(present(b.unit), "es"),
    );
  }

  return [...map.values()].sort(
    (a, b) => a.name.localeCompare(b.name, "es") || (a.supplierId ?? -1) - (b.supplierId ?? -1),
  );
}

function lineFrom(item: ShoppingShareItem): ShoppingShareLine {
  return {
    name: present(item.name),
    quantityLabel: quantityLabel(item.quantity),
    unit: present(item.unit) || "—",
  };
}

/** Grupos listos para imprimir o enviar: ítem, cantidad y unidad, sin precios. */
export function groupShoppingBySupplier(items: readonly ShoppingShareItem[]): ShoppingShareGroup[] {
  return groupShoppingItems(items).map((group) => ({
    supplierId: group.supplierId,
    name: group.name,
    lines: group.items.map(lineFrom),
  }));
}

export function buildShoppingShare(input: {
  title?: string | null;
  items?: readonly ShoppingShareItem[] | null;
}): ShoppingShareSheet {
  const groups = groupShoppingBySupplier(input.items ?? []);
  return {
    title: present(input.title) || "—",
    empty: groups.length === 0,
    emptyLabel: SHOPPING_SHARE_EMPTY,
    groups,
  };
}

export function shoppingShareText(
  input: { title?: string | null; items?: readonly ShoppingShareItem[] | null },
  scope?: { supplierId: number | null },
): string {
  const groups = scope
    ? groupShoppingBySupplier(input.items ?? []).filter((group) => group.supplierId === scope.supplierId)
    : groupShoppingBySupplier(input.items ?? []);
  const title = present(input.title);
  const lines = ["Lista de compras"];
  if (title) lines.push(title);
  lines.push("");
  if (groups.length === 0) {
    lines.push(SHOPPING_SHARE_EMPTY);
    return lines.join("\n");
  }
  groups.forEach((group, index) => {
    if (index > 0) lines.push("");
    lines.push(group.name);
    for (const line of group.lines) {
      lines.push(`${line.quantityLabel} ${line.unit} ${line.name}`);
    }
  });
  return lines.join("\n");
}

/** Sin grupos no hay ítems que enviar ni imprimir: esconde o deshabilita las acciones. */
export function shoppingSheetHasItems(sheet: ShoppingShareSheet | null | undefined): boolean {
  return sheet != null && !sheet.empty;
}

export function supplierSharePhone(
  suppliers: readonly { id: number; phone?: string | null }[],
  supplierId: number | null,
): string | null {
  if (supplierId == null) return null;
  const phone = present(suppliers.find((supplier) => supplier.id === supplierId)?.phone);
  return phone || null;
}

export function shoppingWhatsappHref(phone: string | null | undefined, text: string): string {
  return whatsappPhoneUrl(phone ?? "", text) ?? whatsappTextUrl(text);
}
