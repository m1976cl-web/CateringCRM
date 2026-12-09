import { formatMoney } from "../../api";
import { FormField } from "../FormField";
import type { QuoteTaxBreakdown } from "../../settings";
import type { QuoteItem } from "../../../shared/types";

export function QuoteItemsSection({
  items,
  setItems,
  blankItem,
  tax,
  money,
}: {
  items: QuoteItem[];
  setItems: (next: QuoteItem[]) => void;
  blankItem: () => QuoteItem;
  tax: QuoteTaxBreakdown;
  money: { foodCost: number; margin: number; marginPct: number | null; deposit: number; balance: number };
}) {
  return (
    <div>
      <div className="page-header" style={{ marginBottom: 8 }}>
        <h3 style={{ margin: 0 }}>Ítems</h3>
        <button type="button" className="btn" onClick={() => setItems([...items, blankItem()])}>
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
  );
}
