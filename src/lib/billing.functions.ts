import { createServerFn } from "@tanstack/react-start";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";

export const createCheckoutSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { tier: "pro" | "elite"; origin: string }) => d)
  .handler(async ({ data, context }) => {
    if (data.tier !== "pro" && data.tier !== "elite") throw new Error("Plan no válido");
    const { getStripe, priceForTier } = await import("./billing.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const stripe = getStripe();

    const { data: row } = await supabaseAdmin
      .from("subscriptions")
      .select("provider_customer_id")
      .eq("user_id", context.userId)
      .maybeSingle();

    let customerId = row?.provider_customer_id ?? undefined;
    if (!customerId) {
      const email = (context.claims as { email?: string }).email;
      const customer = await stripe.customers.create({
        ...(email ? { email } : {}),
        metadata: { user_id: context.userId },
      });
      customerId = customer.id;
      await supabaseAdmin
        .from("subscriptions")
        .upsert(
          { user_id: context.userId, provider: "stripe", provider_customer_id: customerId } as never,
          { onConflict: "user_id" },
        );
    }

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: customerId,
      line_items: [{ price: priceForTier(data.tier), quantity: 1 }],
      allow_promotion_codes: true,
      client_reference_id: context.userId,
      subscription_data: { metadata: { user_id: context.userId, tier: data.tier } },
      success_url: `${data.origin}/dashboard?billing=success`,
      cancel_url: `${data.origin}/dashboard?billing=cancelled`,
    });
    if (!session.url) throw new Error("Stripe no devolvió la URL de pago");
    return { url: session.url };
  });

export const createPortalSession = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: { origin: string }) => d)
  .handler(async ({ data, context }) => {
    const { getStripe } = await import("./billing.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("subscriptions")
      .select("provider_customer_id")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!row?.provider_customer_id) throw new Error("Todavía no tienes una suscripción de pago");
    const portal = await getStripe().billingPortal.sessions.create({
      customer: row.provider_customer_id,
      return_url: `${data.origin}/dashboard`,
    });
    return { url: portal.url };
  });

/** Tras volver de Stripe: confirma el pago directamente (no depende de que el webhook ya haya llegado). */
export const confirmCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }) => {
    const { getStripe, syncSubscription } = await import("./billing.server");
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("subscriptions")
      .select("provider_customer_id")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!row?.provider_customer_id) return { tier: "free" as const };
    const list = await getStripe().subscriptions.list({
      customer: row.provider_customer_id,
      status: "all",
      limit: 5,
    });
    const live = list.data.find((s) => ["active", "trialing", "past_due"].includes(s.status)) ?? list.data[0];
    if (!live) return { tier: "free" as const };
    const r = await syncSubscription(live, context.userId);
    return { tier: r.tier };
  });
