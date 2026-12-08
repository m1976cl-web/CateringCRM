import type { Config } from "@netlify/functions";
import { eq } from "drizzle-orm";
import { db } from "../../db";
import { companySettings } from "../../db/schema";
import { normalizeCompanySettings } from "../../shared/companySettings";
import { canManageUsers } from "../../shared/roles";
import { denyIfCannot, denyIfUnauthorized } from "./_shared/auth";
import { error, json, now, readJson } from "./_shared/http";

export default async (req: Request) => {
  if (req.method === "GET") {
    const denied = await denyIfUnauthorized(req);
    if (denied) return denied;
    const [row] = await db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1);
    return json(normalizeCompanySettings(row));
  }

  if (req.method === "PUT") {
    const denied = await denyIfCannot(req, canManageUsers);
    if (denied) return denied;
    const body = await readJson(req);
    const next = normalizeCompanySettings(body);
    await db
      .insert(companySettings)
      .values({ id: 1, ...next, updatedAt: now() })
      .onConflictDoUpdate({
        target: companySettings.id,
        set: { ...next, updatedAt: now() },
      });
    return json(next);
  }

  return error("Método no permitido", 405);
};

export const config: Config = {
  path: "/api/settings",
  method: ["GET", "PUT"],
};
