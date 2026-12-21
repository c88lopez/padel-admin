import { eq } from "drizzle-orm"
import { db } from "@/db"
import { clubSettings } from "@/db/schema"
import type { ClubSettings } from "@/db/schema"
import {
  DEFAULT_APP_SETTINGS,
  withNotificationDefaults,
} from "@/lib/app-settings"
import type {
  AppSettings,
  GeneralSettings,
  NotificationSettings,
  SalesSettings,
  SecuritySettings,
  TimeFormat,
  WeekStart,
} from "@/lib/app-settings"
import type { StaffRole } from "@/lib/users"

// Data access for a club's app settings (no auth). Wrapped by
// app-settings.functions.ts, and read by users.functions.ts to enforce the
// password policy.

function toSettings(row: ClubSettings): AppSettings {
  return {
    general: {
      address: row.address,
      phone: row.phone,
      email: row.email,
      timeFormat: row.timeFormat as TimeFormat,
      weekStart: row.weekStart as WeekStart,
    },
    notifications: withNotificationDefaults(row.notifications),
    security: {
      defaultRole: row.defaultRole as StaffRole,
      passwordMinLength: row.passwordMinLength,
      passwordRequireUppercase: row.passwordRequireUppercase,
      passwordRequireNumber: row.passwordRequireNumber,
      passwordRequireSymbol: row.passwordRequireSymbol,
      passwordExpiryDays: row.passwordExpiryDays,
      sessionTimeoutMinutes: row.sessionTimeoutMinutes,
    },
    sales: { editWindowHours: row.saleEditWindowHours },
  }
}

// A club's settings, or the defaults when it has never saved any.
export async function getAppSettingsRecord(
  clubId: string
): Promise<AppSettings> {
  const rows = await db
    .select()
    .from(clubSettings)
    .where(eq(clubSettings.clubId, clubId))
    .limit(1)
  return rows.length === 0 ? DEFAULT_APP_SETTINGS : toSettings(rows[0])
}

export interface AppSettingsPatch {
  general?: GeneralSettings
  notifications?: NotificationSettings
  security?: SecuritySettings
  sales?: SalesSettings
}

function toColumns(settings: AppSettingsPatch) {
  return {
    ...settings.general,
    ...(settings.notifications && { notifications: settings.notifications }),
    ...settings.security,
    ...(settings.sales && {
      saleEditWindowHours: settings.sales.editWindowHours,
    }),
  }
}

// Replaces the given sections. A club's first save fills the other sections
// with the defaults; later saves only write the patched sections' columns, so
// two pages saving different sections at once don't undo each other.
export async function updateAppSettingsRecord(
  clubId: string,
  patch: AppSettingsPatch
): Promise<AppSettings> {
  const first: AppSettings = { ...DEFAULT_APP_SETTINGS, ...patch }
  await db
    .insert(clubSettings)
    .values({
      clubId,
      ...first.general,
      notifications: first.notifications,
      ...first.security,
      saleEditWindowHours: first.sales.editWindowHours,
    })
    .onConflictDoUpdate({
      target: clubSettings.clubId,
      set: { ...toColumns(patch), updatedAt: new Date() },
    })
  return getAppSettingsRecord(clubId)
}
