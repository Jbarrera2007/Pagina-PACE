import { createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/api/public/stripe/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secret = process.env["STRIPE_WEBHOOK_SECRET"];
        if (!secret) return new Response("Falta STRIPE_WEBHOOK_SECRET", { status: 500 });
        const signature = request.headers.get("stripe-signature");
        if (!signature) return new Response("Sin firma", { status: 400 });

        const { getStripe, syncSubscription } = await import("@/lib/billing.server");
        const stripe = getStripe();
        const body = await request.text();

        let event;
        try {
          event = await stripe.webhooks.constructEventAsync(body, signature, secret);
        } catch (err) {
          console.error("Webhook Stripe: firma inválida", err);
          return new Response("Firma inválida", { status: 400 });
        }

        try {
          switch (event.type) {
            case "checkout.session.completed": {
              const s = event.data.object;
              if (s.mode === "subscription" && typeof s.subscription === "string") {
                const sub = await stripe.subscriptions.retrieve(s.subscription);
                await syncSubscription(sub, s.client_reference_id ?? undefined);
              }
              break;
            }
            case "customer.subscription.created":
            case "customer.subscription.updated":
            case "customer.subscription.deleted":
              await syncSubscription(event.data.object);
              break;
            default:
              break;
          }
        } catch (err) {
          console.error("Webhook Stripe: error procesando", event.type, err);
          return new Response("Error procesando evento", { status: 500 });
        }
        return new Response("ok", { status: 200 });
      },
    },
  },
});
