import type { Config } from "@netlify/functions";
import { eq } from "drizzle-orm";
import { db } from "../../db";
import {
  clients,
  companySettings,
  eventRecipes,
  eventServices,
  events,
  ingredientPrices,
  ingredients,
  purchaseOrderItems,
  purchaseOrders,
  quotePayments,
  quotes,
  recipeIngredients,
  recipes,
  shoppingListItems,
  shoppingLists,
  stockMovements,
  suppliers,
  teamUsers,
} from "../../db/schema";
import { normalizeCompanySettings } from "../../shared/companySettings";
import { canManageUsers } from "../../shared/roles";
import { denyIfCannot } from "./_shared/auth";
import { json } from "./_shared/http";

function iso(value: Date | string | null | undefined): string | null {
  if (value == null) return null;
  return value instanceof Date ? value.toISOString() : String(value);
}

function groupBy<T>(rows: T[], key: (row: T) => number): Map<number, T[]> {
  const map = new Map<number, T[]>();
  for (const row of rows) {
    const id = key(row);
    const list = map.get(id) ?? [];
    list.push(row);
    map.set(id, list);
  }
  return map;
}

export default async (req: Request) => {
  const denied = await denyIfCannot(req, canManageUsers);
  if (denied) return denied;
  if (req.method !== "GET") return json({ error: "Método no permitido" }, 405);

  const [
    clientRows,
    supplierRows,
    ingredientRows,
    recipeRows,
    recipeLinks,
    eventRows,
    serviceRows,
    menuRows,
    quoteRows,
    paymentRows,
    listRows,
    listItems,
    priceRows,
    movementRows,
    orderRows,
    orderItems,
    userRows,
    settingsRows,
  ] = await Promise.all([
    db.select().from(clients),
    db.select().from(suppliers),
    db.select().from(ingredients),
    db.select().from(recipes),
    db
      .select({
        id: recipeIngredients.id,
        recipeId: recipeIngredients.recipeId,
        ingredientId: recipeIngredients.ingredientId,
        quantity: recipeIngredients.quantity,
        name: ingredients.name,
        unit: ingredients.unit,
      })
      .from(recipeIngredients)
      .innerJoin(ingredients, eq(recipeIngredients.ingredientId, ingredients.id)),
    db.select().from(events),
    db.select().from(eventServices),
    db.select().from(eventRecipes),
    db.select().from(quotes),
    db.select().from(quotePayments),
    db.select().from(shoppingLists),
    db
      .select({
        id: shoppingListItems.id,
        shoppingListId: shoppingListItems.shoppingListId,
        ingredientId: shoppingListItems.ingredientId,
        quantity: shoppingListItems.quantity,
        unit: shoppingListItems.unit,
        purchased: shoppingListItems.purchased,
        name: ingredients.name,
        supplierId: ingredients.supplierId,
        supplierName: suppliers.name,
        unitPrice: ingredients.unitPrice,
      })
      .from(shoppingListItems)
      .innerJoin(ingredients, eq(shoppingListItems.ingredientId, ingredients.id))
      .leftJoin(suppliers, eq(ingredients.supplierId, suppliers.id)),
    db.select().from(ingredientPrices),
    db.select().from(stockMovements),
    db.select().from(purchaseOrders),
    db.select().from(purchaseOrderItems),
    db
      .select({
        id: teamUsers.id,
        email: teamUsers.email,
        name: teamUsers.name,
        role: teamUsers.role,
        createdAt: teamUsers.createdAt,
        updatedAt: teamUsers.updatedAt,
      })
      .from(teamUsers),
    db.select().from(companySettings).where(eq(companySettings.id, 1)).limit(1),
  ]);

  const linksByRecipe = groupBy(recipeLinks, (row) => row.recipeId);
  const servicesByEvent = groupBy(serviceRows, (row) => row.eventId);
  const menuByEvent = groupBy(menuRows, (row) => row.eventId);
  const paymentsByQuote = groupBy(paymentRows, (row) => row.quoteId);
  const itemsByList = groupBy(listItems, (row) => row.shoppingListId);
  const itemsByOrder = groupBy(orderItems, (row) => row.purchaseOrderId);

  return json({
    clients: clientRows.map((row) => ({
      ...row,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    })),
    suppliers: supplierRows.map((row) => ({
      ...row,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    })),
    ingredients: ingredientRows.map((row) => ({
      ...row,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    })),
    recipes: recipeRows.map((row) => ({
      ...row,
      ingredients: linksByRecipe.get(row.id) ?? [],
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    })),
    events: eventRows.map((row) => ({
      ...row,
      eventDate: iso(row.eventDate),
      services: (servicesByEvent.get(row.id) ?? []).map((service) => service.serviceType),
      recipes: (menuByEvent.get(row.id) ?? []).map((item) => ({
        id: item.id,
        recipeId: item.recipeId,
        serviceType: item.serviceType,
        portions: item.portions,
      })),
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    })),
    quotes: quoteRows.map((row) => ({
      ...row,
      quoteDate: iso(row.quoteDate),
      dueDate: iso(row.dueDate),
      validUntil: iso(row.validUntil),
      lastContactedAt: iso(row.lastContactedAt),
      payments: (paymentsByQuote.get(row.id) ?? []).map((payment) => ({
        id: payment.id,
        quoteId: payment.quoteId,
        amount: payment.amount,
        paidAt: iso(payment.paidAt),
        method: payment.method,
        notes: payment.notes,
      })),
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    })),
    shoppingLists: listRows.map((row) => ({
      id: row.id,
      eventId: row.eventId,
      status: row.status,
      generatedAt: iso(row.generatedAt),
      items: itemsByList.get(row.id) ?? [],
    })),
    ingredientPrices: priceRows.map((row) => ({
      id: row.id,
      ingredientId: row.ingredientId,
      unitPrice: row.unitPrice,
      recordedAt: iso(row.recordedAt),
    })),
    stockMovements: movementRows.map((row) => ({
      ...row,
      createdAt: iso(row.createdAt),
    })),
    purchaseOrders: orderRows.map((row) => ({
      ...row,
      orderedAt: iso(row.orderedAt),
      receivedAt: iso(row.receivedAt),
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
      items: (itemsByOrder.get(row.id) ?? []).map((item) => ({
        id: item.id,
        ingredientId: item.ingredientId,
        quantity: item.quantity,
        unit: item.unit,
        unitPrice: item.unitPrice,
        receivedQty: item.receivedQty,
      })),
    })),
    teamUsers: userRows.map((row) => ({
      ...row,
      createdAt: iso(row.createdAt),
      updatedAt: iso(row.updatedAt),
    })),
    teamSessions: [],
    teamRecovery: null,
    seq: {},
    companySettings: settingsRows[0] ? normalizeCompanySettings(settingsRows[0]) : null,
  });
};

export const config: Config = {
  path: "/api/backup",
  method: ["GET"],
};
