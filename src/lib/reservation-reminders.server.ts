import { and, eq, isNotNull, isNull, sql } from "drizzle-orm"
import { db } from "@/db"
import { activity, reservation, space, user } from "@/db/schema"
import { withClubScope } from "@/db/tenant"
import { spaceDisplayName } from "@/lib/activities/spaces"
import { activityDisplayName } from "@/lib/activities/templates"
import {
  broadcastValues,
  missingClubValues,
  planRecipients,
} from "@/lib/campaign-recipients"
import type {
  BroadcastClub,
  CampaignCandidate,
} from "@/lib/campaign-recipients"
import { getOrganizationCommunicationsRecord } from "@/lib/communication-settings.server"
import { clubSender } from "@/lib/communications"
import type { SenderSummary } from "@/lib/communications"
import * as service from "@/lib/communications-service.server"
import { confirmationPayload } from "@/lib/confirmation-payload.server"
import { noteOutboundClub } from "@/lib/conversation-club.server"
import { durationLabel } from "@/lib/duration-label"
import { AppError } from "@/lib/errors"
import { logger } from "@/lib/logger.server"
import {
  loadBroadcastClub,
  loadCandidates,
} from "@/lib/message-campaigns.server"
import {
  CLUB_DETAILS,
  isSendable,
  renderTemplate,
  templateButtons,
  toMetaBody,
  VARIABLE_LABELS,
} from "@/lib/message-templates"
import type { TemplateVariable } from "@/lib/message-templates"
import { requireSystemTemplate } from "@/lib/message-templates.server"
import { listActiveClubs } from "@/lib/organization-clubs.server"
import { organizationScope } from "@/lib/organization-scope.server"
import { bookingDateText, refusalLabel } from "@/lib/reservation-confirmation"
import type {
  ConfirmationAnswer,
  ReminderRefusal,
} from "@/lib/reservation-confirmation"
import { confirmationSecret } from "@/lib/reservation-replies.server"
import { getReservationSettingsRecord } from "@/lib/reservation-settings.server"
import { getTelegramBot } from "@/lib/telegram.server"
import type { BotRecord } from "@/lib/telegram.server"
import { nowInZone } from "@/lib/tz"
import { listSenders } from "@/lib/whatsapp-senders.server"

// Asking customers to confirm their bookings (step 6 of the workspace's
// communications.plan.md): the reminder job (src/jobs/send-reminders.ts), for
// every booking that's near, and staff's Pedir confirmación, for one. No auth.

const answers: readonly ConfirmationAnswer[] = ["confirm", "decline"]

/** What a club's reminders are written and sent with. */
interface ReminderContext {
  clubId: string
  club: BroadcastClub
  template: Awaited<ReturnType<typeof requireSystemTemplate>>
  sender: SenderSummary | null
  bot: BotRecord | null
}

async function reminderContext(clubId: string): Promise<ReminderContext> {
  return {
    clubId,
    club: await loadBroadcastClub(clubId),
    template: await requireSystemTemplate("reservation_reminder"),
    sender: clubSender(await listSenders(), clubId),
    bot: await getTelegramBot(),
  }
}

const bookingColumns = {
  id: reservation.id,
  date: reservation.date,
  startTime: reservation.startTime,
  durationMinutes: reservation.durationMinutes,
  customerId: reservation.customerId,
  customerName: reservation.customerName,
  bookedBy: sql<string>`coalesce(${user.name}, ${reservation.bookedBy})`,
  spaceName: space.name,
  spaceType: space.type,
  activity,
}

const selectBookings = () =>
  db
    .select(bookingColumns)
    .from(reservation)
    .innerJoin(space, eq(space.id, reservation.spaceId))
    .leftJoin(activity, eq(activity.id, space.activityId))
    .leftJoin(user, eq(user.id, reservation.bookedByUserId))

type Booking = Awaited<ReturnType<typeof selectBookings>>[number]

// A booking's start, in its club's wall-clock time.
const startsAt = sql`(${reservation.date} + ${reservation.startTime})`

async function clubNowText(clubId: string, now: Date): Promise<string> {
  const { timezone } = await getReservationSettingsRecord(clubId)
  const { date, time } = nowInZone(timezone, now)
  return `${date} ${time}`
}

function bookingValues(
  booking: Booking,
  club: BroadcastClub
): Partial<Record<TemplateVariable, string>> {
  return {
    ...broadcastValues(club, booking.customerName),
    fecha: bookingDateText(booking.date),
    hora: booking.startTime,
    duracion: durationLabel(booking.durationMinutes),
    espacio: spaceDisplayName({
      name: booking.spaceName,
      type: booking.spaceType,
    }),
    actividad: booking.activity ? activityDisplayName(booking.activity) : "",
    reservado_por: booking.bookedBy.trim(),
  }
}

/**
 * Asks one booking's customer to confirm. The row stays locked while the
 * service takes the message, and is marked only then: a crash leaves it to
 * ask again, and the key (the booking as it is, or staff's click) keeps the
 * service from sending it twice. `onlyUnasked` is the job's: a booking
 * someone asked about meanwhile is left alone.
 */
async function askToConfirm(
  context: ReminderContext,
  booking: Booking,
  candidate: CampaignCandidate | undefined,
  options: { key: string; onlyUnasked: boolean; now: Date }
): Promise<"sent" | "skipped" | { refused: ReminderRefusal }> {
  const { clubId, club, template, sender, bot } = context
  if (!candidate) return { refused: "noPhone" }
  const { variables } = toMetaBody(template.body)
  const values = bookingValues(booking, club)
  if (variables.some((name) => !values[name]))
    return { refused: "missingValues" }
  const plan = planRecipients(
    [candidate],
    template.category,
    !sender
      ? "noNumber"
      : isSendable(template.status) && template.serviceTemplateId
        ? "ok"
        : "notApproved"
  )
  const recipient = plan.recipients.at(0)
  if (!recipient) return { refused: plan.skipped[0].reason }

  const senderId = recipient.channel === "telegram" ? bot?.id : sender?.id
  if (!senderId) return { refused: "noNumber" }
  const secret = confirmationSecret()
  const payloads = answers.map((a) => confirmationPayload(a, booking, secret))
  const metadata = {
    purpose: "reminder",
    clubId,
    customerId: candidate.customerId,
    reservationId: booking.id,
    ...(recipient.channel === "telegram"
      ? { channel: "telegram", chatId: recipient.to }
      : {}),
  }
  const idempotencyKey = `reminder:${booking.id}:${options.key}`

  const sent = await db.transaction(async (tx) => {
    const locked = await tx
      .select({ id: reservation.id })
      .from(reservation)
      .where(
        and(
          eq(reservation.id, booking.id),
          eq(reservation.clubId, clubId),
          // Unless it was moved since it was read.
          eq(reservation.date, booking.date),
          eq(reservation.startTime, booking.startTime),
          eq(reservation.customerId, candidate.customerId),
          options.onlyUnasked
            ? isNull(reservation.confirmationStatus)
            : undefined
        )
      )
      .for("update", { skipLocked: true })
    if (locked.length === 0) return false
    if (recipient.channel === "telegram")
      await service.sendMessage(organizationScope(), {
        senderId,
        to: recipient.to,
        text: renderTemplate(template.body, values),
        buttons: templateButtons(template.purpose).map((label, i) => ({
          label,
          payload: payloads[i],
        })),
        metadata,
        idempotencyKey,
      })
    else
      await service.sendBatch(organizationScope(), {
        senderId,
        templateId: template.serviceTemplateId ?? "",
        recipients: [
          {
            to: recipient.to,
            variables: variables.map((name) => values[name] ?? ""),
            buttonPayloads: payloads,
            metadata,
            idempotencyKey,
          },
        ],
      })
    await tx
      .update(reservation)
      .set({
        confirmationStatus: "pending",
        confirmationRequestedAt: options.now,
        confirmationResponse: null,
        confirmationRespondedAt: null,
        confirmationMessageId: null,
      })
      .where(eq(reservation.id, booking.id))
    return true
  })
  if (!sent) return "skipped"
  await noteOutboundClub(recipient.channel, senderId, [recipient.to], clubId)
  return "sent"
}

export interface ReminderRun {
  sent: number
  // The service refused the message; asked again on the next run.
  failed: number
  refused: Partial<Record<ReminderRefusal, number>>
}

async function sendClubReminders(
  clubId: string,
  hoursBefore: number,
  now: Date,
  run: ReminderRun
): Promise<void> {
  const from = await clubNowText(clubId, now)
  const due = await selectBookings()
    .where(
      and(
        eq(reservation.clubId, clubId),
        isNull(reservation.confirmationStatus),
        isNotNull(reservation.customerId),
        sql`${startsAt} > ${from}::timestamp`,
        sql`${startsAt} <= ${from}::timestamp + make_interval(hours => ${hoursBefore}::int)`
      )
    )
    .orderBy(reservation.date, reservation.startTime)
  if (due.length === 0) return
  const context = await reminderContext(clubId)
  const candidates = new Map(
    (
      await loadCandidates(
        [],
        [...new Set(due.flatMap((b) => b.customerId ?? []))]
      )
    ).map((c) => [c.customerId, c])
  )
  for (const booking of due) {
    try {
      const result = await askToConfirm(
        context,
        booking,
        candidates.get(booking.customerId ?? ""),
        {
          key: `${booking.date}T${booking.startTime}:${booking.customerId}`,
          onlyUnasked: true,
          now,
        }
      )
      if (result === "sent") run.sent++
      else if (result !== "skipped")
        run.refused[result.refused] = (run.refused[result.refused] ?? 0) + 1
    } catch (err) {
      // One booking's refusal doesn't stop the rest; an unreachable service
      // does.
      if (!(err instanceof service.ServiceError)) throw err
      logger.warn({ err, reservationId: booking.id }, "reminder refused")
      run.failed++
    }
  }
}

/**
 * Asks about every booking of the organization that starts within its
 * reminder hours and nobody was asked about, in each active club. Does
 * nothing with the module or the reminders off.
 */
export async function sendDueReminders(
  now: Date = new Date()
): Promise<ReminderRun> {
  const run: ReminderRun = { sent: 0, failed: 0, refused: {} }
  const settings = await getOrganizationCommunicationsRecord()
  if (!settings.enabled || !settings.remindersEnabled) return run
  for (const { id } of await listActiveClubs())
    await withClubScope(id, () =>
      sendClubReminders(id, settings.reminderHoursBefore, now, run)
    )
  return run
}

const fail = (code: string, message: string) =>
  new AppError(`errors.confirmation.${code}`, message)

/**
 * Staff's Pedir confirmación: asks now, whatever the reminder settings, or
 * again. The key comes from the browser, once per click.
 */
export async function requestConfirmation(
  clubId: string,
  reservationId: string,
  key: string,
  now: Date = new Date()
): Promise<void> {
  if (!(await getOrganizationCommunicationsRecord()).enabled)
    throw fail(
      "disabled",
      "Las comunicaciones están desactivadas para la organización."
    )
  const booking = (
    await selectBookings().where(
      and(
        eq(reservation.id, reservationId),
        eq(reservation.clubId, clubId),
        sql`${startsAt} > ${await clubNowText(clubId, now)}::timestamp`
      )
    )
  ).at(0)
  if (!booking) throw fail("notFound", "Esa reserva ya empezó o ya no existe.")
  if (!booking.customerId)
    throw fail(
      "noCustomer",
      "La reserva no está vinculada a un cliente: no hay a quién escribirle."
    )
  const [candidate] = await loadCandidates([], [booking.customerId])
  let result: Awaited<ReturnType<typeof askToConfirm>>
  try {
    result = await askToConfirm(
      await reminderContext(clubId),
      booking,
      candidate,
      { key: `staff:${key}`, onlyUnasked: false, now }
    )
  } catch (error) {
    if (error instanceof service.ServiceError)
      throw fail(
        "refused",
        `El servicio de mensajes rechazó el mensaje: ${error.message}`
      )
    throw error
  }
  if (result === "skipped")
    throw fail("changed", "La reserva cambió recién. Inténtalo de nuevo.")
  if (result !== "sent") throw fail("cannotAsk", refusalLabel(result.refused))
}

/** What keeps reminders from going out, for Ajustes; empty when nothing. */
export async function reminderWarnings(): Promise<string[]> {
  const template = await requireSystemTemplate("reservation_reminder")
  const senders = await listSenders()
  const warnings: string[] = []
  if (senders.length > 0 && !isSendable(template.status))
    warnings.push(
      `WhatsApp todavía no aprobó la plantilla «${template.name}»: hasta entonces, los recordatorios solo salen por Telegram.`
    )
  const { variables } = toMetaBody(template.body)
  for (const { id, name } of await listActiveClubs()) {
    const missing = missingClubValues(
      variables.filter((v) => CLUB_DETAILS.includes(v)),
      await loadBroadcastClub(id)
    )
    if (missing.length > 0)
      warnings.push(
        `${name} no tiene cargado: ${missing.map((v) => VARIABLE_LABELS[v]).join(", ")}. Sus reservas no reciben recordatorio hasta completarlo en Configuración → General.`
      )
  }
  return warnings
}
