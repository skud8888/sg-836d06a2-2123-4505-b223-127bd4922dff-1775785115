import { createHmac, timingSafeEqual } from "crypto";
import type { NextApiRequest, NextApiResponse } from "next";
import { buffer } from "micro";

type QBOWebhookPayload = {
  eventNotifications?: Array<{
    realmId: string;
    dataChangeEvent?: {
      entities?: Array<{
        name: string;
        id: string;
        operation: string;
        lastUpdated: string;
      }>;
    };
  }>;
};

export const config = {
  api: {
    bodyParser: false,
  },
};

function verifySignature(payload: Buffer, signature: string, verifier: string): boolean {
  const digest = createHmac("sha256", verifier).update(payload).digest("base64");
  const expected = Buffer.from(digest);
  const received = Buffer.from(signature);
  if (expected.length !== received.length) {
    return false;
  }
  return timingSafeEqual(expected, received);
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const verifier = process.env.QBO_WEBHOOK_VERIFIER_TOKEN;
  const signatureHeader = req.headers["intuit-signature"];
  const signature = Array.isArray(signatureHeader) ? signatureHeader[0] : signatureHeader;
  if (!verifier || !signature) {
    return res.status(401).json({ error: "Invalid signature" });
  }

  try {
    const rawBody = await buffer(req);
    if (!verifySignature(rawBody, signature, verifier)) {
      return res.status(401).json({ error: "Invalid signature" });
    }

    const payload = JSON.parse(rawBody.toString("utf8")) as QBOWebhookPayload;
    const notifications = payload.eventNotifications ?? [];

    for (const notification of notifications) {
      const entities = notification.dataChangeEvent?.entities ?? [];
      for (const entity of entities) {
        if (entity.name === "Invoice") {
          await handleInvoiceUpdate(entity.id, entity.operation);
        } else if (entity.name === "Payment") {
          await handlePaymentUpdate(entity.id, entity.operation);
        }
      }
    }

    res.status(200).json({ success: true });
  } catch {
    console.error("QBO webhook error");
    res.status(500).json({ error: "Internal server error" });
  }
}

async function handleInvoiceUpdate(qboInvoiceId: string, operation: string) {
  if (operation === "Update" || operation === "Create") {
    console.log("Processing invoice update:", qboInvoiceId);
  }
}

async function handlePaymentUpdate(qboPaymentId: string, operation: string) {
  if (operation === "Update" || operation === "Create") {
    console.log("Processing payment update:", qboPaymentId);
  }
}
