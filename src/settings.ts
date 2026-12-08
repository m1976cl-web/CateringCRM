import {
  DEFAULT_COMPANY_SETTINGS,
  normalizeCompanySettings,
  quoteTaxBreakdown as sharedQuoteTaxBreakdown,
  type CompanySettings,
  type QuoteTaxBreakdown,
} from "../shared/companySettings";

export { DEFAULT_COMPANY_SETTINGS, normalizeCompanySettings };
export type { CompanySettings, QuoteTaxBreakdown };

export const SETTINGS_KEY = "catering-crm:settings";

export function quoteTaxBreakdown(net: number, settings?: CompanySettings): QuoteTaxBreakdown {
  return sharedQuoteTaxBreakdown(net, settings ?? loadCompanySettings());
}

export function loadCompanySettings(): CompanySettings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...DEFAULT_COMPANY_SETTINGS };
    return normalizeCompanySettings(JSON.parse(raw) as Partial<CompanySettings>);
  } catch {
    return { ...DEFAULT_COMPANY_SETTINGS };
  }
}

export function saveCompanySettings(settings: CompanySettings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(normalizeCompanySettings(settings)));
}
