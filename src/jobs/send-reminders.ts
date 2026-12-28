// Asks customers to confirm the bookings that are near, in every active
// organization (src/lib/reservation-reminders.server.ts). The send-reminders
// CronJob runs it every few minutes (k8s/jobs/send-reminders.yaml), bundled
// into the image as dist/send-reminders.mjs; locally, `make send-reminders`.
import { pool } from "@/db"
import { withOrganizationScope } from "@/db/tenant"
import { logger } from "@/lib/logger.server"
import { listOrganizationRecords } from "@/lib/organizations.server"
import { sendDueReminders } from "@/lib/reservation-reminders.server"

try {
  for (const { id, status } of await listOrganizationRecords()) {
    if (status !== "active") continue
    try {
      const run = await withOrganizationScope(id, () => sendDueReminders())
      if (run.sent || run.failed || Object.keys(run.refused).length > 0)
        logger.info({ organizationId: id, ...run }, "reminders sent")
    } catch (err) {
      // The other organizations still get theirs; the job shows as failed.
      logger.error({ err, organizationId: id }, "reminders failed")
      process.exitCode = 1
    }
  }
} finally {
  await pool.end()
}
