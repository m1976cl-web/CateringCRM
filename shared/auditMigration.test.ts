import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// Chequeos estructurales de la migración 014 (sin base de datos).
const migDir = resolve(process.cwd(), "supabase/migrations");
const sql = readFileSync(resolve(migDir, "014_audit_rls_grants_demo_login.sql"), "utf8");
const normalized = sql.replace(/\s+/g, " ").toLowerCase();

describe("migración 014_audit_rls_grants_demo_login.sql", () => {
  it("revoca EXECUTE de crm_auth_demo a PUBLIC y anon, sin volver a otorgar a anon", () => {
    expect(normalized).toContain("revoke execute on function public.crm_auth_demo() from public");
    expect(normalized).toContain("revoke execute on function public.crm_auth_demo() from anon");
    expect(sql).not.toMatch(/grant\s+execute\s+on\s+function\s+public\.crm_auth_demo\(\)\s+to\s+[^;]*\banon\b/i);
  });

  const tables = [
    "public.ingredient_prices",
    "public.purchase_orders",
    "public.purchase_order_items",
    "public.stock_movements",
    "public.company_settings",
  ];

  it("otorga SELECT, INSERT, UPDATE, DELETE de las 5 tablas a anon y authenticated", () => {
    const grant = normalized.match(
      /grant\s+select,\s*insert,\s*update,\s*delete\s+on\s+table\s+(.*?)\s+to\s+anon,\s*authenticated/,
    );
    expect(grant).not.toBeNull();
    for (const table of tables) {
      expect(grant?.[1]).toContain(table);
    }
  });

  it("las 5 tablas tienen RLS habilitado y políticas de sesión de equipo", () => {
    const read = (name: string) =>
      readFileSync(resolve(migDir, name), "utf8").replace(/\s+/g, " ").toLowerCase();
    const m008 = read("008_ops_features.sql");
    const m009 = read("009_stock_purchases.sql");
    const m013 = read("013_company_settings.sql");
    expect(m008).toContain("alter table public.ingredient_prices enable row level security");
    expect(m009).toContain("alter table public.purchase_orders enable row level security");
    expect(m009).toContain("alter table public.purchase_order_items enable row level security");
    expect(m009).toContain("alter table public.stock_movements enable row level security");
    expect(m013).toContain("alter table public.company_settings enable row level security");
    for (const table of [
      "public.ingredient_prices",
      "public.purchase_orders",
      "public.purchase_order_items",
      "public.stock_movements",
    ]) {
      expect(m008 + m009).toMatch(
        new RegExp(
          `create policy "team_session_all" on ${table.replace(".", "\\.")} for all to anon, authenticated using \\(public\\.crm_is_team_member\\(\\)\\)`,
        ),
      );
    }
    // company_settings: la política de 013 la reemplaza 014 con políticas por operación
    // que siguen exigiendo sesión de equipo válida (member para leer, admin para escribir).
    expect(m013).toMatch(
      /create policy "team_session_all" on public\.company_settings for all to anon, authenticated using \(public\.crm_is_team_member\(\)\)/,
    );
    expect(normalized).toContain(
      'create policy "team_session_select" on public.company_settings for select to anon, authenticated using (public.crm_is_team_member())',
    );
  });

  it("company_settings: lectura para el equipo, escritura solo admin, con trigger y función de rol", () => {
    expect(normalized).toMatch(
      /create\s+policy\s+"team_session_select"\s+on\s+public\.company_settings\s+for\s+select[\s\S]*?using\s+\(public\.crm_is_team_member\(\)\)/,
    );
    for (const op of ["insert", "update", "delete"]) {
      expect(normalized).toMatch(
        new RegExp(
          `create\\s+policy\\s+"team_session_${op}"\\s+on\\s+public\\.company_settings\\s+for\\s+${op}[\\s\\S]*?crm_is_team_admin\\(\\)`,
        ),
      );
    }
    expect(normalized).toContain("drop policy if exists \"team_session_all\" on public.company_settings");
    expect(normalized).toContain(
      "create trigger crm_enforce_role before insert or update or delete on public.company_settings",
    );
    // La función crm_enforce_role copiada menciona company_settings.
    const lower = sql.toLowerCase();
    const fnBody = lower.slice(
      lower.indexOf("create or replace function public.crm_enforce_role()"),
      lower.indexOf("drop trigger if exists crm_enforce_role on public.company_settings"),
    );
    expect(fnBody).toContain("'company_settings'");
    expect(normalized).toContain("create or replace function public.crm_is_team_admin()");
  });

  it("las migraciones 001 a 013 no fueron modificadas (chequeo simple)", () => {
    const m006 = readFileSync(resolve(migDir, "006_team_rls.sql"), "utf8");
    expect(m006).toContain(
      "ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;",
    );
    const m013 = readFileSync(resolve(migDir, "013_company_settings.sql"), "utf8");
    expect(m013).toContain(
      'CREATE POLICY "team_session_all" ON public.company_settings',
    );
  });
});