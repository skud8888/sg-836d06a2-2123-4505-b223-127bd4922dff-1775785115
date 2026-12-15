import type { NextApiRequest, NextApiResponse } from "next";
import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";

const stripe = new Stripe(process.env.STRIPE_SECRET_KEY!, {
  apiVersion: "2025-01-27.acacia"
});

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL!,
  process.env.SUPABASE_SERVICE_ROLE_KEY!
);

const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;

type PaymentType = "full" | "deposit" | "custom";

function siteUrl(): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "");
  if (configured && /^https?:\/\//.test(configured)) {
    return configured;
  }
  return "http://localhost:3000";
}

function parsePaymentType(value: unknown): PaymentType {
  if (value === "full" || value === "deposit" || value === "custom") {
    return value;
  }
  return "full";
}

export default async function handler(
  req: NextApiRequest,
  res: NextApiResponse
) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  try {
    const { bookingId, amount, currency = "aud", metadata = {} } = req.body ?? {};

    if (typeof bookingId !== "string" || !SAFE_ID.test(bookingId)) {
      return res.status(400).json({ error: "Missing required fields" });
    }

    if (typeof currency !== "string" || !/^[a-z]{3}$/i.test(currency)) {
      return res.status(400).json({ error: "Invalid currency" });
    }

    // Get booking details
    const { data: booking, error: bookingError } = await supabase
      .from("bookings")
      .select("*, scheduled_classes(course_templates(name))")
      .eq("id", bookingId)
      .single();

    if (bookingError || !booking) {
      return res.status(404).json({ error: "Booking not found" });
    }

    const outstanding = Number(booking.total_amount) - Number(booking.paid_amount ?? 0);
    if (!Number.isFinite(outstanding) || outstanding <= 0) {
      return res.status(400).json({ error: "Nothing left to pay" });
    }

    const deposit = Math.round(Number(booking.total_amount) * 0.3 * 100) / 100;
    const paymentType = parsePaymentType(metadata?.paymentType);
    let charge = outstanding;
    switch (paymentType) {
      case "full":
        charge = outstanding;
        break;
      case "deposit":
        charge = Math.min(deposit, outstanding);
        break;
      case "custom": {
        const requested = Number(amount);
        if (!Number.isFinite(requested) || requested <= 0 || requested > outstanding + 0.001) {
          return res.status(400).json({ error: "Invalid payment amount" });
        }
        charge = Math.min(requested, outstanding);
        break;
      }
      default: {
        const unexpected: never = paymentType;
        console.error("Unexpected payment type", unexpected);
        return res.status(400).json({ error: "Invalid payment type" });
      }
    }

    if (!Number.isFinite(charge) || charge <= 0) {
      return res.status(400).json({ error: "Invalid payment amount" });
    }

    const site = siteUrl();
    const classId = String(booking.scheduled_class_id ?? "");
    if (!SAFE_ID.test(classId)) {
      return res.status(400).json({ error: "Booking is missing a class" });
    }

    // Create Stripe checkout session. Redirect targets come from configuration,
    // never from the request Origin header.
    const session = await stripe.checkout.sessions.create({
      payment_method_types: ["card"],
      line_items: [
        {
          price_data: {
            currency: currency.toLowerCase(),
            product_data: {
              name: booking.scheduled_classes?.course_templates?.name || "Course Booking",
              description: `Booking for ${booking.student_name}`,
            },
            unit_amount: Math.round(charge * 100),
          },
          quantity: 1,
        },
      ],
      mode: "payment",
      success_url: `${site}/booking/payment-success?session_id={CHECKOUT_SESSION_ID}&booking_id=${bookingId}`,
      cancel_url: `${site}/booking/${classId}?canceled=true`,
      metadata: {
        bookingId,
        paymentType,
      },
      customer_email: booking.student_email,
    });

    // Store payment intent reference
    await supabase.from("stripe_payments").insert({
      booking_id: bookingId,
      stripe_checkout_session_id: session.id,
      stripe_payment_intent_id: session.payment_intent as string || "pending",
      amount: charge,
      currency,
      status: "pending",
      metadata: {
        session_url: session.url,
      },
    });

    res.status(200).json({ sessionId: session.id, url: session.url });
  } catch (error: any) {
    console.error("Stripe checkout error:", error);
    res.status(500).json({ error: "Failed to create checkout session" });
  }
}