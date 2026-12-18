import { getPool } from "../db.js";
import { passwordProblem } from "./password-rules.js";
import { hashPassword } from "./tokens.js";

/**
 * Idempotent first-boot admin from ADMIN_USERNAME / ADMIN_PASSWORD.
 * Skips if unset or if the username already exists (does not reset passwords).
 * The password must meet the same rules as one chosen on screen; if not, no admin is made and `problem` says why.
 */
export async function ensureAdminFromEnv(): Promise<{ result: "created" | "exists" | "skipped" | "too_simple"; problem?: string }> {
  const username = (process.env.ADMIN_USERNAME || "").trim();
  const password = process.env.ADMIN_PASSWORD || "";
  if (!username || !password) {
    return { result: "skipped" };
  }

  const pool = getPool();
  const existing = await pool.query(
    `SELECT id FROM users WHERE username = $1 LIMIT 1`,
    [username]
  );
  if ((existing.rowCount ?? 0) > 0) {
    return { result: "exists" };
  }
  const problem = passwordProblem(password, username);
  if (problem) {
    return { result: "too_simple", problem };
  }

  const passwordHash = await hashPassword(password);
  await pool.query(
    `INSERT INTO users (username, password_hash, display_name, role, is_active)
     VALUES ($1, $2, $3, 'admin', true)`,
    // No name of its own yet: screens show the username until the owner sets one (role ≠ name).
    [username, passwordHash, null]
  );
  return { result: "created" };
}
