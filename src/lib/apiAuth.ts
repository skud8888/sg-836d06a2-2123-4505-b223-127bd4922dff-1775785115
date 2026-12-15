import { createHash, timingSafeEqual } from "crypto";
import type { NextApiRequest } from "next";
import { createClient, type SupabaseClient, type User } from "@supabase/supabase-js";

type AuthFailure = { ok: false; status: number; error: string };
type AuthSuccess = { ok: true; user: User; admin: SupabaseClient };

export function getSupabaseAdmin(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    return null;
  }
  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

export function secretsEqual(left: string, right: string): boolean {
  const leftHash = createHash("sha256").update(left).digest();
  const rightHash = createHash("sha256").update(right).digest();
  return timingSafeEqual(leftHash, rightHash);
}

function bearerToken(req: NextApiRequest): string {
  const header = req.headers.authorization;
  const value = Array.isArray(header) ? header[0] : header;
  if (!value?.startsWith("Bearer ")) {
    return "";
  }
  return value.slice("Bearer ".length).trim();
}

export function isAuthFailure(
  result: AuthSuccess | AuthFailure
): result is AuthFailure {
  return result.ok === false;
}

export async function requireUser(req: NextApiRequest): Promise<AuthSuccess | AuthFailure> {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { ok: false, status: 500, error: "Server configuration error" };
  }

  const token = bearerToken(req);
  if (!token) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  const { data, error } = await admin.auth.getUser(token);
  if (error || !data.user) {
    return { ok: false, status: 401, error: "Unauthorized" };
  }

  return { ok: true, user: data.user, admin };
}

export async function requireSuperAdmin(
  req: NextApiRequest
): Promise<AuthSuccess | AuthFailure> {
  const result = await requireUser(req);
  if (!result.ok) {
    return result;
  }

  const { data: userRoles, error } = await result.admin
    .from("user_roles")
    .select("role")
    .eq("user_id", result.user.id);

  if (error) {
    return { ok: false, status: 500, error: "Failed to verify permissions" };
  }

  const isSuperAdmin = userRoles?.some((role) => role.role === "super_admin");
  if (!isSuperAdmin) {
    return { ok: false, status: 403, error: "Forbidden" };
  }

  return result;
}
