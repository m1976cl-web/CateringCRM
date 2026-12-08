import { describe, expect, it } from "vitest";
import {
  DEFAULT_COMPANY_SETTINGS,
  normalizeCompanySettings,
  quoteTaxBreakdown,
} from "./companySettings";

describe("companySettings", () => {
  it("normaliza valores faltantes o fuera de rango usando defaults seguros", () => {
    expect(normalizeCompanySettings(null)).toEqual(DEFAULT_COMPANY_SETTINGS);
    expect(
      normalizeCompanySettings({
        companyName: "Banquetes Sur",
        quoteValidityDays: -5,
        ivaRate: 150,
        addIva: false,
      }),
    ).toEqual({
      ...DEFAULT_COMPANY_SETTINGS,
      companyName: "Banquetes Sur",
      quoteValidityDays: 15,
      ivaRate: 19,
      addIva: false,
    });
  });

  it("calcula el desglose con y sin IVA", () => {
    expect(quoteTaxBreakdown(100000, { ...DEFAULT_COMPANY_SETTINGS, addIva: true, ivaRate: 19 })).toEqual({
      net: 100000,
      iva: 19000,
      total: 119000,
      addIva: true,
      ivaRate: 19,
    });
    expect(quoteTaxBreakdown(100000, { ...DEFAULT_COMPANY_SETTINGS, addIva: false, ivaRate: 19 })).toEqual({
      net: 100000,
      iva: 0,
      total: 100000,
      addIva: false,
      ivaRate: 19,
    });
  });
});
