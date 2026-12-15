import type { NextApiRequest, NextApiResponse } from "next";
import { getSupabaseAdmin, secretsEqual } from "@/lib/apiAuth";

function headerValue(value: string | string[] | undefined): string {
  if (Array.isArray(value)) {
    return value[0] ?? "";
  }
  return value ?? "";
}

export default async function handler(req: NextApiRequest, res: NextApiResponse) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const setupToken = process.env.SETUP_ADMIN_TOKEN;
  const providedToken = headerValue(req.headers["x-setup-token"]);
  if (!setupToken || !providedToken || !secretsEqual(providedToken, setupToken)) {
    return res.status(401).json({ error: "Unauthorized" });
  }

  const supabaseAdmin = getSupabaseAdmin();
  if (!supabaseAdmin) {
    return res.status(500).json({ error: "Server configuration error" });
  }

  try {
    const { email, password, fullName } = req.body ?? {};

    if (!email || !password) {
      return res.status(400).json({ error: "Email and password are required" });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email) || password.length < 8) {
      return res.status(400).json({ error: "Invalid email or password" });
    }

    const { data: existingAdmins, error: adminLookupError } = await supabaseAdmin
      .from("user_roles")
      .select("user_id")
      .eq("role", "super_admin")
      .limit(1);

    if (adminLookupError) {
      console.error("Error checking existing admins");
      return res.status(500).json({ error: "Failed to verify setup state" });
    }

    if (existingAdmins && existingAdmins.length > 0) {
      return res.status(409).json({ error: "An administrator already exists" });
    }

    const { data: createData, error: createError } = await supabaseAdmin.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: {
        full_name: fullName || "Admin User",
      },
    });

    if (createError || !createData.user) {
      console.error("Error creating initial admin");
      return res.status(400).json({ error: "Failed to create admin user" });
    }

    const userId = createData.user.id;

    const { error: profileError } = await supabaseAdmin.from("profiles").upsert(
      {
        id: userId,
        email,
        full_name: fullName || "Admin User",
        updated_at: new Date().toISOString(),
      },
      { onConflict: "id" }
    );

    if (profileError) {
      console.error("Error creating profile");
    }

    const { error: roleError } = await supabaseAdmin.from("user_roles").upsert(
      {
        user_id: userId,
        role: "super_admin",
      },
      { onConflict: "user_id,role" }
    );

    if (roleError) {
      console.error("Error creating role");
      return res.status(500).json({ error: "Admin user was created but the role could not be assigned" });
    }

    const { error: notifError } = await supabaseAdmin.from("notification_preferences").upsert(
      {
        user_id: userId,
        has_seen_admin_tour: false,
      },
      { onConflict: "user_id" }
    );

    if (notifError) {
      console.error("Error creating notification preferences");
    }

    return res.status(200).json({
      success: true,
      message: "Admin user setup complete. You can now login.",
    });
  } catch {
    console.error("Server error during initial admin setup");
    return res.status(500).json({ error: "Internal server error" });
  }
}
