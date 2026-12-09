export type CompanySettings = {
  companyName: string;
  phone: string;
  email: string;
  address: string;
  quoteNotes: string;
  quoteValidityDays: number;
  addIva: boolean;
  ivaRate: number;
};

export const DEFAULT_COMPANY_SETTINGS: CompanySettings = {
  companyName: "",
  phone: "",
  email: "",
  address: "",
  quoteNotes: "Cotización válida por el plazo indicado. Precio sujeto a cambios de menú.",
  quoteValidityDays: 15,
  addIva: true,
  ivaRate: 19,
};

export type QuoteTaxBreakdown = {
  net: number;
  iva: number;
  total: number;
  addIva: boolean;
  ivaRate: number;
};

function asText(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function asPositiveInt(value: unknown, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 1) return fallback;
  return Math.round(n);
}

function asRate(value: unknown, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n) || n < 0 || n > 100) return fallback;
  return n;
}

export function normalizeCompanySettings(raw: Partial<CompanySettings> | null | undefined): CompanySettings {
  const src = raw ?? {};
  return {
    companyName: asText(src.companyName, DEFAULT_COMPANY_SETTINGS.companyName),
    phone: asText(src.phone, DEFAULT_COMPANY_SETTINGS.phone),
    email: asText(src.email, DEFAULT_COMPANY_SETTINGS.email),
    address: asText(src.address, DEFAULT_COMPANY_SETTINGS.address),
    quoteNotes:
      typeof src.quoteNotes === "string" ? src.quoteNotes : DEFAULT_COMPANY_SETTINGS.quoteNotes,
    quoteValidityDays: asPositiveInt(
      src.quoteValidityDays,
      DEFAULT_COMPANY_SETTINGS.quoteValidityDays,
    ),
    addIva: typeof src.addIva === "boolean" ? src.addIva : DEFAULT_COMPANY_SETTINGS.addIva,
    ivaRate: asRate(src.ivaRate, DEFAULT_COMPANY_SETTINGS.ivaRate),
  };
}

export function quoteTaxBreakdown(
  net: number,
  settings: CompanySettings = DEFAULT_COMPANY_SETTINGS,
): QuoteTaxBreakdown {
  const rate = settings.ivaRate > 0 ? settings.ivaRate : 19;
  if (!settings.addIva) {
    return { net, iva: 0, total: net, addIva: false, ivaRate: rate };
  }
  const iva = Math.round(net * (rate / 100));
  return { net, iva, total: net + iva, addIva: true, ivaRate: rate };
}
