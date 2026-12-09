import { formatMoney } from "../../api";
import { FormField } from "../FormField";
import {
  EXPENSE_CATEGORIES,
  EXPENSE_CATEGORY_LABELS,
  STAFF_ROLES,
  STAFF_ROLE_LABELS,
  type EventExpense,
  type EventStaff,
  type ExpenseCategory,
  type PackingItem,
  type StaffRole,
} from "../../../shared/ops";

export function EventOpsSection({
  packingItems,
  setPackingItems,
  expenses,
  setExpenses,
  extraCost,
  staff,
  setStaff,
}: {
  packingItems: PackingItem[];
  setPackingItems: (next: PackingItem[]) => void;
  expenses: EventExpense[];
  setExpenses: (next: EventExpense[]) => void;
  extraCost: number;
  staff: EventStaff[];
  setStaff: (next: EventStaff[]) => void;
}) {
  return (
    <>
      <section>
        <h3 style={{ marginBottom: 8 }}>Lista de packing / montaje</h3>
        <p className="meta" style={{ marginTop: 0 }}>
          Marca lo que ya está listo para cargar. Se imprime en la hoja del día y en la hoja de producción.
        </p>
        {packingItems.map((item, idx) => (
          <div key={item.id} className="inline-row" style={{ marginBottom: 8, alignItems: "center" }}>
            <label className="inline-row" style={{ flex: 1 }}>
              <input
                type="checkbox"
                checked={item.packed}
                onChange={(e) => {
                  const next = [...packingItems];
                  next[idx] = { ...item, packed: e.target.checked };
                  setPackingItems(next);
                }}
              />
              <input
                value={item.label}
                onChange={(e) => {
                  const next = [...packingItems];
                  next[idx] = { ...item, label: e.target.value };
                  setPackingItems(next);
                }}
              />
            </label>
            <input
              type="number"
              min={1}
              style={{ maxWidth: 80 }}
              value={item.quantity}
              onChange={(e) => {
                const next = [...packingItems];
                next[idx] = { ...item, quantity: Math.max(1, Number(e.target.value) || 1) };
                setPackingItems(next);
              }}
            />
            <button
              type="button"
              className="btn danger"
              onClick={() => setPackingItems(packingItems.filter((_, i) => i !== idx))}
            >
              Quitar
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn"
          onClick={() =>
            setPackingItems([
              ...packingItems,
              {
                id: Math.max(0, ...packingItems.map((p) => p.id)) + 1,
                label: "",
                quantity: 1,
                packed: false,
              },
            ])
          }
        >
          Agregar ítem
        </button>
      </section>

      <section>
        <h3 style={{ marginBottom: 8 }}>Gastos del evento</h3>
        <p className="meta" style={{ marginTop: 0 }}>
          Transporte, personal extra, arriendo… se restan del precio de venta para ver el margen real.
          {extraCost > 0 ? ` Extra acumulado: ${formatMoney(extraCost)}.` : ""}
        </p>
        {expenses.map((row, idx) => (
          <div key={row.id} className="inline-row" style={{ marginBottom: 8 }}>
            <FormField label="Descripción">
              <input
                value={row.description}
                onChange={(e) => {
                  const next = [...expenses];
                  next[idx] = { ...row, description: e.target.value };
                  setExpenses(next);
                }}
              />
            </FormField>
            <FormField label="Monto">
              <input
                type="number"
                min={0}
                value={row.amount}
                onChange={(e) => {
                  const next = [...expenses];
                  next[idx] = { ...row, amount: Math.max(0, Number(e.target.value) || 0) };
                  setExpenses(next);
                }}
              />
            </FormField>
            <FormField label="Tipo">
              <select
                value={row.category}
                onChange={(e) => {
                  const next = [...expenses];
                  next[idx] = { ...row, category: e.target.value as ExpenseCategory };
                  setExpenses(next);
                }}
              >
                {EXPENSE_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {EXPENSE_CATEGORY_LABELS[c]}
                  </option>
                ))}
              </select>
            </FormField>
            <button
              type="button"
              className="btn danger"
              onClick={() => setExpenses(expenses.filter((_, i) => i !== idx))}
            >
              Quitar
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn"
          onClick={() =>
            setExpenses([
              ...expenses,
              {
                id: Math.max(0, ...expenses.map((x) => x.id)) + 1,
                description: "",
                amount: 0,
                category: "otro",
              },
            ])
          }
        >
          Agregar gasto
        </button>
      </section>

      <section>
        <h3 style={{ marginBottom: 8 }}>Personal del servicio</h3>
        {staff.map((row, idx) => (
          <div key={row.id} className="inline-row" style={{ marginBottom: 8 }}>
            <FormField label="Nombre">
              <input
                value={row.name}
                onChange={(e) => {
                  const next = [...staff];
                  next[idx] = { ...row, name: e.target.value };
                  setStaff(next);
                }}
              />
            </FormField>
            <FormField label="Rol">
              <select
                value={row.role}
                onChange={(e) => {
                  const next = [...staff];
                  next[idx] = { ...row, role: e.target.value as StaffRole };
                  setStaff(next);
                }}
              >
                {STAFF_ROLES.map((r) => (
                  <option key={r} value={r}>
                    {STAFF_ROLE_LABELS[r]}
                  </option>
                ))}
              </select>
            </FormField>
            <FormField label="Notas">
              <input
                value={row.notes ?? ""}
                onChange={(e) => {
                  const next = [...staff];
                  next[idx] = { ...row, notes: e.target.value || null };
                  setStaff(next);
                }}
              />
            </FormField>
            <button
              type="button"
              className="btn danger"
              onClick={() => setStaff(staff.filter((_, i) => i !== idx))}
            >
              Quitar
            </button>
          </div>
        ))}
        <button
          type="button"
          className="btn"
          onClick={() =>
            setStaff([
              ...staff,
              {
                id: Math.max(0, ...staff.map((x) => x.id)) + 1,
                name: "",
                role: "servicio",
                notes: null,
              },
            ])
          }
        >
          Agregar persona
        </button>
      </section>
    </>
  );
}
