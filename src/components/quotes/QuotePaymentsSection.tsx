import { toDatetimeLocal } from "../../api";
import { FormField } from "../FormField";
import {
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABELS,
  type PaymentMethod,
  type QuotePaymentInput,
} from "../../../shared/types";

export function QuotePaymentsSection({
  payments,
  setPayments,
  grandTotal,
  blankPayment,
}: {
  payments: QuotePaymentInput[];
  setPayments: (next: QuotePaymentInput[]) => void;
  grandTotal: number;
  blankPayment: (amount?: number) => QuotePaymentInput;
}) {
  return (
    <div>
      <div className="page-header" style={{ marginBottom: 8 }}>
        <h3 style={{ margin: 0 }}>Abonos</h3>
        <div className="page-actions">
          <button
            type="button"
            className="btn"
            disabled={grandTotal <= 0}
            onClick={() => setPayments([...payments, blankPayment(Math.round(grandTotal * 0.3))])}
          >
            + 30%
          </button>
          <button
            type="button"
            className="btn"
            disabled={grandTotal <= 0}
            onClick={() => setPayments([...payments, blankPayment(Math.round(grandTotal * 0.5))])}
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
  );
}
