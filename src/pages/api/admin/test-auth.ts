import type { NextApiRequest, NextApiResponse } from "next";
import { isAuthFailure, requireSuperAdmin } from "@/lib/apiAuth";

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "GET" && req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const auth = await requireSuperAdmin(req);
  if (isAuthFailure(auth)) {
    return res.status(auth.status).json({ error: auth.error });
  }

  const checks = {
    supabase_url: Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL),
    service_role_key: Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY),
  };

  let adminClientWorks = false;
  try {
    const { error } = await auth.admin.from("profiles").select("id").limit(1);
    adminClientWorks = !error;
  } catch {
    adminClientWorks = false;
  }

  return res.status(200).json({
    checks,
    adminClientWorks,
  });
}
