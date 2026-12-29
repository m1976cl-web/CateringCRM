export const DEMO_USER_EMAIL = "demo@cateringcrm.app";
export const DEMO_USER_NAME = "Prueba";

/** Deshabilitado por defecto: solo true con 'true', '1', 'yes', 'on' o 'si' (trim + lowercase). */
export function parseDemoLoginFlag(raw: string | null | undefined): boolean {
  if (raw == null) return false;
  const v = raw.trim().toLowerCase();
  return v === "true" || v === "1" || v === "yes" || v === "on" || v === "si";
}

export function isDemoUserEmail(email: string | null | undefined): boolean {
  return normalizeDemoEmail(email) === DEMO_USER_EMAIL;
}

function normalizeDemoEmail(email: string | null | undefined): string {
  return String(email ?? "").trim().toLowerCase();
}
