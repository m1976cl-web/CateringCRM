import type { CloudMigrationPlan } from "../../shared/cloudMigration";
import { randomToken } from "../../shared/password";
import { getSupabase } from "../supabase";
import { assertOk, fail } from "./shared";

export async function isCloudBusinessEmpty(): Promise<boolean> {
  const db = getSupabase();
  const [
    { count: c },
    { count: s },
    { count: i },
    { count: r },
    { count: e },
    { count: q },
  ] = await Promise.all([
    db.from("clients").select("*", { count: "exact", head: true }),
    db.from("suppliers").select("*", { count: "exact", head: true }),
    db.from("ingredients").select("*", { count: "exact", head: true }),
    db.from("recipes").select("*", { count: "exact", head: true }),
    db.from("events").select("*", { count: "exact", head: true }),
    db.from("quotes").select("*", { count: "exact", head: true }),
  ]);
  return (
    (c ?? 0) === 0 &&
    (s ?? 0) === 0 &&
    (i ?? 0) === 0 &&
    (r ?? 0) === 0 &&
    (e ?? 0) === 0 &&
    (q ?? 0) === 0
  );
}

export async function importBackupToSupabase(plan: CloudMigrationPlan): Promise<{
  clients: number;
  events: number;
  recipes: number;
  quotes: number;
}> {
  const empty = await isCloudBusinessEmpty();
  if (!empty) {
    fail("La nube ya tiene datos. Para evitar duplicados, solo se puede migrar cuando la nube está vacía.");
  }

  const db = getSupabase();
  const supplierMap = new Map<number, number>();
  const ingredientMap = new Map<number, number>();
  const recipeMap = new Map<number, number>();
  const clientMap = new Map<number, number>();
  const eventMap = new Map<number, number>();
  const quoteMap = new Map<number, number>();
  const orderMap = new Map<number, number>();

  for (const sup of plan.suppliers) {
    const { data, error } = await db
      .from("suppliers")
      .insert({
        name: sup.name,
        contact_name: sup.contactName,
        phone: sup.phone,
        email: sup.email,
        notes: sup.notes,
      })
      .select("id")
      .single();
    const row = assertOk(data as { id: number } | null, error, `No se pudo subir el proveedor ${sup.name}`);
    supplierMap.set(sup.oldId, row.id);
  }

  for (const ing of plan.ingredients) {
    const { data, error } = await db
      .from("ingredients")
      .insert({
        name: ing.name,
        unit: ing.unit,
        supplier_id: ing.oldSupplierId ? (supplierMap.get(ing.oldSupplierId) ?? null) : null,
        unit_price: ing.unitPrice,
        stock_qty: ing.stockQty,
        min_stock: ing.minStock,
      })
      .select("id")
      .single();
    const row = assertOk(data as { id: number } | null, error, `No se pudo subir el ingrediente ${ing.name}`);
    ingredientMap.set(ing.oldId, row.id);
  }

  if (plan.ingredientPrices.length > 0) {
    const rows = plan.ingredientPrices
      .map((p) => {
        const ingredient_id = ingredientMap.get(p.oldIngredientId);
        return ingredient_id
          ? { ingredient_id, unit_price: p.unitPrice, recorded_at: p.recordedAt }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    if (rows.length > 0) {
      const { error } = await db.from("ingredient_prices").insert(rows);
      if (error) throw new Error(error.message);
    }
  }

  for (const recipe of plan.recipes) {
    const { data, error } = await db
      .from("recipes")
      .insert({
        name: recipe.name,
        yield_portions: recipe.yieldPortions,
        category: recipe.category,
        suitable_services: recipe.suitableServices,
        instructions: recipe.instructions,
        estimated_cost: recipe.estimatedCost,
        image_url: recipe.imageUrl,
        allergen_tags: recipe.allergenTags,
      })
      .select("id")
      .single();
    const row = assertOk(data as { id: number } | null, error, `No se pudo subir la receta ${recipe.name}`);
    recipeMap.set(recipe.oldId, row.id);

    const links = recipe.ingredients
      .map((item) => {
        const ingredient_id = ingredientMap.get(item.oldIngredientId);
        return ingredient_id ? { recipe_id: row.id, ingredient_id, quantity: item.quantity } : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    if (links.length > 0) {
      const { error: linkErr } = await db.from("recipe_ingredients").insert(links);
      if (linkErr) throw new Error(linkErr.message);
    }
  }

  for (const client of plan.clients) {
    const { data, error } = await db
      .from("clients")
      .insert({
        name: client.name,
        phone: client.phone,
        email: client.email,
        company: client.company,
        notes: client.notes,
      })
      .select("id")
      .single();
    const row = assertOk(data as { id: number } | null, error, `No se pudo subir el cliente ${client.name}`);
    clientMap.set(client.oldId, row.id);
  }

  for (const ev of plan.events) {
    const client_id = clientMap.get(ev.oldClientId);
    if (!client_id) fail(`Cliente faltante para el evento ${ev.title}`);
    const { data, error } = await db
      .from("events")
      .insert({
        client_id,
        title: ev.title,
        event_date: ev.eventDate,
        location: ev.location,
        attendees: ev.attendees,
        status: ev.status,
        dietary_restrictions: ev.dietaryRestrictions,
        dietary_tags: ev.dietaryTags,
        setup_time: ev.setupTime,
        service_time: ev.serviceTime,
        end_time: ev.endTime,
        venue_contact: ev.venueContact,
        venue_phone: ev.venuePhone,
        packing_items: ev.packingItems,
        expenses: ev.expenses,
        staff: ev.staff,
        notes: ev.notes,
        estimated_cost: ev.estimatedCost,
        stock_consumed: ev.stockConsumed,
      })
      .select("id")
      .single();
    const row = assertOk(data as { id: number } | null, error, `No se pudo subir el evento ${ev.title}`);
    eventMap.set(ev.oldId, row.id);

    if (ev.services.length > 0) {
      const { error: svcErr } = await db
        .from("event_services")
        .insert(ev.services.map((service_type) => ({ event_id: row.id, service_type })));
      if (svcErr) throw new Error(svcErr.message);
    }
    const menuRows = ev.recipes
      .map((item) => {
        const recipe_id = recipeMap.get(item.oldRecipeId);
        return recipe_id
          ? {
              event_id: row.id,
              recipe_id,
              service_type: item.serviceType,
              portions: item.portions,
            }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    if (menuRows.length > 0) {
      const { error: menuErr } = await db.from("event_recipes").insert(menuRows);
      if (menuErr) throw new Error(menuErr.message);
    }
  }

  for (const q of plan.quotes) {
    const event_id = eventMap.get(q.oldEventId);
    if (!event_id) continue;
    const { data, error } = await db
      .from("quotes")
      .insert({
        event_id,
        quote_number: q.quoteNumber,
        quote_date: q.quoteDate,
        items: q.items,
        total: q.total,
        notes: q.notes,
        status: q.status,
        deposit_amount: q.depositAmount,
        food_cost: q.foodCost,
        version: q.version,
        parent_quote_id: q.oldParentQuoteId ? (quoteMap.get(q.oldParentQuoteId) ?? null) : null,
        public_token: q.publicToken ?? randomToken().slice(0, 32),
        due_date: q.dueDate,
        valid_until: q.validUntil,
        last_contacted_at: q.lastContactedAt,
      })
      .select("id")
      .single();
    const row = assertOk(data as { id: number } | null, error, "No se pudo subir una cotización");
    quoteMap.set(q.oldId, row.id);

    if (q.payments.length > 0) {
      const { error: payErr } = await db.from("quote_payments").insert(
        q.payments.map((p) => ({
          quote_id: row.id,
          amount: p.amount,
          paid_at: p.paidAt,
          method: p.method,
          notes: p.notes ?? null,
        })),
      );
      if (payErr) throw new Error(payErr.message);
    }
  }

  for (const list of plan.shoppingLists) {
    const event_id = eventMap.get(list.oldEventId);
    if (!event_id) continue;
    const { data, error } = await db
      .from("shopping_lists")
      .insert({
        event_id,
        status: list.status,
        generated_at: list.generatedAt,
      })
      .select("id")
      .single();
    const row = assertOk(data as { id: number } | null, error, "No se pudo subir una lista de compras");
    const items = list.items
      .map((item) => {
        const ingredient_id = ingredientMap.get(item.oldIngredientId);
        return ingredient_id
          ? {
              shopping_list_id: row.id,
              ingredient_id,
              quantity: item.quantity,
              unit: item.unit,
              purchased: item.purchased,
            }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    if (items.length > 0) {
      const { error: itemErr } = await db.from("shopping_list_items").insert(items);
      if (itemErr) throw new Error(itemErr.message);
    }
  }

  for (const po of plan.purchaseOrders) {
    const { data, error } = await db
      .from("purchase_orders")
      .insert({
        supplier_id: po.oldSupplierId ? (supplierMap.get(po.oldSupplierId) ?? null) : null,
        event_id: po.oldEventId ? (eventMap.get(po.oldEventId) ?? null) : null,
        status: po.status,
        invoice_number: po.invoiceNumber,
        invoice_total: po.invoiceTotal,
        notes: po.notes,
        ordered_at: po.orderedAt,
        received_at: po.receivedAt,
      })
      .select("id")
      .single();
    const row = assertOk(data as { id: number } | null, error, "No se pudo subir una orden de compra");
    orderMap.set(po.oldId, row.id);
    const items = po.items
      .map((item) => {
        const ingredient_id = ingredientMap.get(item.oldIngredientId);
        return ingredient_id
          ? {
              purchase_order_id: row.id,
              ingredient_id,
              quantity: item.quantity,
              unit: item.unit,
              unit_price: item.unitPrice,
              received_qty: item.receivedQty,
            }
          : null;
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    if (items.length > 0) {
      const { error: itemErr } = await db.from("purchase_order_items").insert(items);
      if (itemErr) throw new Error(itemErr.message);
    }
  }

  if (plan.stockMovements.length > 0) {
    const rows = plan.stockMovements
      .map((m) => {
        const ingredient_id = ingredientMap.get(m.oldIngredientId);
        if (!ingredient_id) return null;
        return {
          ingredient_id,
          qty: m.qty,
          kind: m.kind,
          note: m.note,
          event_id: m.oldEventId ? (eventMap.get(m.oldEventId) ?? null) : null,
          purchase_order_id: m.oldPurchaseOrderId ? (orderMap.get(m.oldPurchaseOrderId) ?? null) : null,
          created_at: m.createdAt,
        };
      })
      .filter((x): x is NonNullable<typeof x> => Boolean(x));
    if (rows.length > 0) {
      const { error } = await db.from("stock_movements").insert(rows);
      if (error) throw new Error(error.message);
    }
  }

  if (plan.companySettings) {
    const s = plan.companySettings;
    const { error } = await db.from("company_settings").upsert(
      {
        id: 1,
        company_name: s.companyName,
        phone: s.phone,
        email: s.email,
        address: s.address,
        quote_notes: s.quoteNotes,
        quote_validity_days: s.quoteValidityDays,
        add_iva: s.addIva,
        iva_rate: s.ivaRate,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" },
    );
    if (error) throw new Error(error.message);
  }

  return {
    clients: clientMap.size,
    events: eventMap.size,
    recipes: recipeMap.size,
    quotes: quoteMap.size,
  };
}
