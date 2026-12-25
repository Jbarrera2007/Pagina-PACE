import Stripe from "stripe";
import type { PlanTier } from "./plans";

export function billingEnv() {
  const secret = process.env["STRIPE_SECRET_KEY"];
  const proPrice = process.env["STRIPE_PRICE_PRO"];
  const elitePrice = process.env["STRIPE_PRICE_ELITE"];
  if (!secret || !proPrice || !elitePrice) {
    throw new Error(
      "Pagos sin configurar: faltan STRIPE_SECRET_KEY, STRIPE_PRICE_PRO o STRIPE_PRICE_ELITE en el .env",
    );
  }
  return { secret, proPrice, elitePrice };
}

let _stripe: Stripe | undefined;
export function getStripe(): Stripe {
  if (!_stripe) _stripe = new Stripe(billingEnv().secret);
  return _stripe;
}

export function priceForTier(tier: Exclude<PlanTier, "free">): string {
  const env = billingEnv();
  return tier === "pro" ? env.proPrice : env.elitePrice;
}

export function tierFromPriceId(priceId: string | undefined | null): PlanTier {
  if (!priceId) return "free";
  if (priceId === process.env["STRIPE_PRICE_ELITE"]) return "elite";
  if (priceId === process.env["STRIPE_PRICE_PRO"]) return "pro";
  return "free";
}

/** Estados de Stripe que dan acceso a las funciones de pago. */
export function isEntitled(status: string): boolean {
  return status === "active" || status === "trialing" || status === "past_due";
}

/** Guarda en la tabla subscriptions el estado real de una suscripción de Stripe. */
export async function syncSubscription(sub: Stripe.Subscription, userIdHint?: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const customerId = typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const item = sub.items.data[0];
  const priceId = item?.price.id;
  const tier = isEntitled(sub.status) ? tierFromPriceId(priceId) : "free";

  let userId = userIdHint ?? (sub.metadata?.["user_id"] as string | undefined);
  if (!userId) {
    const { data } = await supabaseAdmin
      .from("subscriptions")
      .select("user_id")
      .eq("provider_customer_id", customerId)
      .maybeSingle();
    userId = data?.user_id;
  }
  if (!userId) throw new Error(`Suscripción ${sub.id} sin usuario asociado`);

  const periodEndSec =
    (item as unknown as { current_period_end?: number } | undefined)?.current_period_end ??
    (sub as unknown as { current_period_end?: number }).current_period_end;

  const { error } = await supabaseAdmin.from("subscriptions").upsert(
    {
      user_id: userId,
      tier,
      status: sub.status,
      provider: "stripe",
      provider_customer_id: customerId,
      provider_subscription_id: sub.id,
      current_period_end: periodEndSec ? new Date(periodEndSec * 1000).toISOString() : null,
      cancel_at_period_end: sub.cancel_at_period_end,
    } as never,
    { onConflict: "user_id" },
  );
  if (error) throw new Error(error.message);
  return { userId, tier };
}

/** Plan efectivo de un usuario leído con privilegios de servidor (no manipulable). */
export async function getServerTier(userId: string): Promise<PlanTier> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("subscriptions")
    .select("tier,status")
    .eq("user_id", userId)
    .maybeSingle();
  if (!data) return "free";
  return isEntitled(data.status) ? (data.tier as PlanTier) : "free";
}
