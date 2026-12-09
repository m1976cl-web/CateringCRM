import type { Config, Context } from "@netlify/functions";
import { asc, eq } from "drizzle-orm";
import { db } from "../../db";
import { ingredientPrices, ingredients, suppliers } from "../../db/schema";
import { isIngredientUnit } from "../../shared/types";
import { asNumber, error, json, now, readJson } from "./_shared/http";
import { denyIfCannot, denyIfUnauthorized } from "./_shared/auth";
import { canEditPrices } from "../../shared/roles";
import { applyCatalogDelta } from "./_shared/stock";

export default async (req: Request, _context: Context) => {
  const denied =
    req.method === "GET" ? await denyIfUnauthorized(req) : await denyIfCannot(req, canEditPrices);
  if (denied) return denied;

  if (req.method === "GET") {
    const [rows, priceRows] = await Promise.all([
      db
        .select({
          id: ingredients.id,
          name: ingredients.name,
          unit: ingredients.unit,
          supplierId: ingredients.supplierId,
          unitPrice: ingredients.unitPrice,
          stockQty: ingredients.stockQty,
          minStock: ingredients.minStock,
          createdAt: ingredients.createdAt,
          updatedAt: ingredients.updatedAt,
          supplierName: suppliers.name,
        })
        .from(ingredients)
        .leftJoin(suppliers, eq(ingredients.supplierId, suppliers.id))
        .orderBy(asc(ingredients.name)),
      db.select().from(ingredientPrices).orderBy(asc(ingredientPrices.recordedAt)),
    ]);
    const history = new Map<number, Array<{ id: number; unitPrice: number; recordedAt: Date }>>();
    for (const h of priceRows) {
      const list = history.get(h.ingredientId) ?? [];
      list.push({ id: h.id, unitPrice: h.unitPrice, recordedAt: h.recordedAt });
      history.set(h.ingredientId, list);
    }
    return json(
      rows.map((row) => ({
        ...row,
        priceHistory: history.get(row.id) ?? [],
      })),
    );
  }

  const body = await readJson(req);
  const name = String(body.name ?? "").trim();
  if (!name) return error("El nombre del ingrediente es obligatorio");
  if (!isIngredientUnit(body.unit)) return error("Unidad inválida");

  const supplierId =
    body.supplierId === null || body.supplierId === undefined || body.supplierId === ""
      ? null
      : asNumber(body.supplierId, 0) || null;

  const [created] = await db
    .insert(ingredients)
    .values({
      name,
      unit: body.unit,
      supplierId,
      unitPrice:
        body.unitPrice === null || body.unitPrice === undefined || body.unitPrice === ""
          ? null
          : asNumber(body.unitPrice),
      stockQty: 0,
      minStock: Math.max(0, asNumber(body.minStock, 0)),
      createdAt: now(),
      updatedAt: now(),
    })
    .returning();

  const initial = Math.max(0, asNumber(body.stockQty, 0));
  if (initial > 0) {
    await applyCatalogDelta({
      ingredientId: created.id,
      delta: initial,
      kind: "entrada",
      note: "Stock inicial",
    });
    created.stockQty = initial;
  }
  if (created.unitPrice != null) {
    await db.insert(ingredientPrices).values({
      ingredientId: created.id,
      unitPrice: created.unitPrice,
      recordedAt: now(),
    });
  }

  return json(
    {
      ...created,
      priceHistory:
        created.unitPrice != null
          ? [{ id: 1, unitPrice: created.unitPrice, recordedAt: created.createdAt }]
          : [],
    },
    201,
  );
};

export const config: Config = {
  path: "/api/ingredients",
  method: ["GET", "POST"],
};
