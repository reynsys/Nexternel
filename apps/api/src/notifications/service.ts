import { getPool } from "../db.js";
import { publishChange } from "../live/changes.js";
import { phoneKindOfBell, sendToPhones } from "../phones/service.js";

export type NotificationLevel = "info" | "warning" | "alert";

export type NotificationRecord = {
  id: string;
  source: string;
  sourceName: string;
  level: NotificationLevel;
  title: string;
  body: string;
  createdAt: string;
};

const KEEP = 500;

export function normalizeLevel(raw: unknown): NotificationLevel {
  return raw === "warning" || raw === "alert" ? raw : "info";
}

/** Which of a plugin's messages reach the bell (Settings → Extensions). */
export type PluginBell = "all" | "important" | "none";

export function normalizePluginBell(raw: unknown): PluginBell {
  return raw === "all" || raw === "none" ? raw : "important";
}

/**
 * The level a plugin's message gets in the bell, or null when it is not shown. Red ("alarm") is
 * kept for Nexternel itself (status lights, problems with the system), so plugins reach amber at most.
 * A "reminder" is one the person set up themselves: it looks like information, and only "none" stops it.
 */
export function pluginMessageLevel(requested: unknown, bell: PluginBell): NotificationLevel | null {
  const level = normalizeLevel(requested) === "info" ? "info" : "warning";
  if (bell === "none") return null;
  if (requested === "reminder") return "info";
  if (bell === "important" && level === "info") return null;
  return level;
}

const LEVEL_RANK: Record<NotificationLevel, number> = { info: 1, warning: 2, alert: 3 };

/** Add a message to the bell. `source` is e.g. "plugin:ai" or "system". */
export async function addNotification(
  input: {
    source: string;
    sourceName: string;
    level: NotificationLevel;
    title: string;
    body?: string;
    /** Only for people who manage users: shown in their bell and sent to their phones only. */
    forAdmins?: boolean;
  },
  /** `phones: false`: the sender puts it on phones itself (automations choose the people). */
  opts: { phones?: boolean } = {}
): Promise<NotificationRecord> {
  const pool = getPool();
  const res = await pool.query<{ id: string; created_at: Date }>(
    `INSERT INTO notifications (source, source_name, level, title, body, for_admins)
     VALUES ($1, $2, $3, $4, $5, $6) RETURNING id, created_at`,
    [input.source, input.sourceName.slice(0, 120), input.level, input.title.slice(0, 200), (input.body ?? "").slice(0, 4000), Boolean(input.forAdmins)]
  );
  // Keep the list bounded.
  await pool.query(
    `DELETE FROM notifications WHERE id IN (
       SELECT id FROM notifications ORDER BY created_at DESC OFFSET $1
     )`,
    [KEEP]
  );
  const row = res.rows[0]!;
  publishChange("notifications");
  // Also on everyone's phone, for those who want this kind (warnings and alarms, extensions).
  const kind = opts.phones === false ? null : phoneKindOfBell(input.source, input.level);
  if (kind) {
    const to = input.forAdmins ? await userIdsWhoManageUsers() : "everyone";
    void sendToPhones({ to, kind, level: input.level, sourceName: input.sourceName, title: input.title, body: input.body }).catch(() => undefined);
  }
  return {
    id: row.id,
    source: input.source,
    sourceName: input.sourceName,
    level: input.level,
    title: input.title,
    body: input.body ?? "",
    createdAt: row.created_at.toISOString(),
  };
}

/** Active people whose role may manage users (the same rule as the Users page). */
async function userIdsWhoManageUsers(): Promise<string[]> {
  const r = await getPool().query<{ id: string }>(
    `SELECT u.id FROM users u JOIN roles r ON r.slug = u.role
      WHERE u.is_active AND (r.is_admin OR r.slug = 'admin' OR (r.permissions->>'manageUsers') = 'true')`
  );
  return r.rows.map((row) => row.id);
}

export async function listNotifications(
  userId: string,
  limit: number,
  /** Whether this person manages users: only they see messages meant for administrators. */
  managesUsers: boolean,
  /** true: the messages this person cleared, instead of the ones still in the list. */
  cleared = false
): Promise<{ items: NotificationRecord[]; hasCleared: boolean; unreadCount: number; unreadLevel: NotificationLevel | null; lastReadAt: string | null }> {
  const pool = getPool();
  const read = await pool.query<{ last_read_at: Date; has_cleared: boolean }>(
    `SELECT last_read_at, EXISTS (SELECT 1 FROM notifications n WHERE n.created_at <= r.cleared_at AND ($2 OR NOT n.for_admins)) AS has_cleared
       FROM notification_reads r WHERE user_id = $1`,
    [userId, managesUsers]
  );
  const lastReadAt = read.rows[0]?.last_read_at ?? null;
  const rows = await pool.query<{
    id: string; source: string; source_name: string; level: string; title: string; body: string; created_at: Date;
  }>(
    `SELECT id, source, source_name, level, title, body, created_at
     FROM notifications
     WHERE ($2 OR NOT for_admins)
       AND (created_at <= COALESCE((SELECT cleared_at FROM notification_reads WHERE user_id = $3), '-infinity')) = $4
     ORDER BY created_at DESC LIMIT $1`,
    [Math.min(Math.max(limit, 1), KEEP), managesUsers, userId, cleared]
  );
  const unread = await pool.query<{ n: string; level: string }>(
    `SELECT COUNT(*)::text AS n, level FROM notifications
     WHERE created_at > COALESCE($1::timestamptz, '-infinity') AND ($2 OR NOT for_admins) GROUP BY level`,
    [lastReadAt, managesUsers]
  );
  let unreadCount = 0;
  let unreadLevel: NotificationLevel | null = null;
  for (const r of unread.rows) {
    unreadCount += Number(r.n);
    const level = normalizeLevel(r.level);
    if (!unreadLevel || LEVEL_RANK[level] > LEVEL_RANK[unreadLevel]) unreadLevel = level;
  }
  return {
    items: rows.rows.map((r) => ({
      id: r.id,
      source: r.source,
      sourceName: r.source_name,
      level: normalizeLevel(r.level),
      title: r.title,
      body: r.body,
      createdAt: r.created_at.toISOString(),
    })),
    /** This person cleared messages that are still kept: the bell offers "Show cleared". */
    hasCleared: read.rows[0]?.has_cleared ?? false,
    unreadCount,
    /** The most important unread message's level: the bell's colour. */
    unreadLevel,
    lastReadAt: lastReadAt ? lastReadAt.toISOString() : null,
  };
}

export async function markAllNotificationsRead(userId: string): Promise<void> {
  await getPool().query(
    `INSERT INTO notification_reads (user_id, last_read_at) VALUES ($1, NOW())
     ON CONFLICT (user_id) DO UPDATE SET last_read_at = NOW()`,
    [userId]
  );
}

/**
 * Empty this person's own list, up to and including the newest message they saw: one that came in meanwhile stays.
 * Nothing is deleted; the cleared messages stay readable until newer ones push them out (KEEP).
 */
export async function clearNotifications(userId: string, newestSeen: string): Promise<void> {
  await getPool().query(
    `INSERT INTO notification_reads (user_id, last_read_at, cleared_at)
       SELECT $1, created_at, created_at FROM notifications WHERE id = $2
     ON CONFLICT (user_id) DO UPDATE SET
       cleared_at = GREATEST(notification_reads.cleared_at, EXCLUDED.cleared_at),
       last_read_at = GREATEST(notification_reads.last_read_at, EXCLUDED.last_read_at)`,
    [userId, newestSeen]
  );
  publishChange("notifications");
}
