import { and, asc, eq, isNull, ne } from "drizzle-orm"
import { z } from "zod"
import { db } from "@/db"
import { whatsappSender } from "@/db/schema"
import type { WhatsappSender } from "@/db/schema"
import { ApiError } from "@/lib/api-auth"
import { getClubRecord } from "@/lib/clubs.server"
import * as service from "@/lib/communications-service.server"
import type { SenderSummary } from "@/lib/communications"
import { organizationScope } from "@/lib/organization-scope.server"

// The organization's WhatsApp numbers (no auth). The platform API provisions
// them, registering each in the communications service with the row's id; the
// app only reads them. One without a club is the organization's shared
// number, one with a club is that club's own.

const metaId = z.string().regex(/^\d{1,32}$/, "Want Meta's numeric id.")

export const senderInput = z.object({
  wabaId: metaId,
  displayPhone: z.string().trim().min(1).max(32),
  label: z.string().trim().max(100).default(""),
  // null: the organization's shared number.
  clubId: z.string().min(1).nullable().default(null),
})
export type SenderInput = z.output<typeof senderInput>

export const phoneNumberIdParam = metaId

export type SenderRecord = Pick<
  WhatsappSender,
  | "id"
  | "clubId"
  | "phoneNumberId"
  | "wabaId"
  | "displayPhone"
  | "label"
  | "createdAt"
>

const columns = {
  id: whatsappSender.id,
  clubId: whatsappSender.clubId,
  phoneNumberId: whatsappSender.phoneNumberId,
  wabaId: whatsappSender.wabaId,
  displayPhone: whatsappSender.displayPhone,
  label: whatsappSender.label,
  createdAt: whatsappSender.createdAt,
}

const inOrganization = () =>
  eq(whatsappSender.organizationId, organizationScope())

export function listSenderRecords(): Promise<SenderRecord[]> {
  return db
    .select(columns)
    .from(whatsappSender)
    .where(inOrganization())
    .orderBy(asc(whatsappSender.createdAt))
}

const summary = (s: SenderRecord): SenderSummary => ({
  id: s.id,
  displayPhone: s.displayPhone,
  label: s.label,
})

/** The two numbers a club can send from: the shared one and its own. */
export async function getClubSenders(clubId: string): Promise<{
  organization: SenderSummary | null
  club: SenderSummary | null
}> {
  const senders = await listSenderRecords()
  const shared = senders.find((s) => s.clubId === null)
  const own = senders.find((s) => s.clubId === clubId)
  return {
    organization: shared ? summary(shared) : null,
    club: own ? summary(own) : null,
  }
}

/**
 * The WhatsApp Business Account the organization's templates are submitted
 * to: its numbers', which all share one (the platform API enforces it).
 */
export async function organizationWabaId(): Promise<string | null> {
  const senders = await listSenderRecords()
  return senders.at(0)?.wabaId ?? null
}

/**
 * Registers a number, or changes one, by Meta's phone number id: in the
 * service first, inside the transaction, so a failure there leaves nothing
 * behind. Returns the sender and whether it's new.
 */
export async function putSenderRecord(
  phoneNumberId: string,
  input: SenderInput
): Promise<{ sender: SenderRecord; created: boolean }> {
  const organizationId = organizationScope()
  if (input.clubId && !(await getClubRecord(input.clubId)))
    throw new ApiError(404, "Club not found.")

  return db.transaction(async (tx) => {
    const others = await tx
      .select(columns)
      .from(whatsappSender)
      .where(
        and(inOrganization(), ne(whatsappSender.phoneNumberId, phoneNumberId))
      )
      .for("update")
    if (others.some((s) => s.wabaId !== input.wabaId))
      throw new ApiError(
        409,
        "The organization's numbers must share one WhatsApp Business Account."
      )
    if (others.some((s) => s.clubId === input.clubId))
      throw new ApiError(
        409,
        input.clubId
          ? "The club already has its own number."
          : "The organization already has a shared number."
      )

    const existing = (
      await tx
        .select(columns)
        .from(whatsappSender)
        .where(
          and(inOrganization(), eq(whatsappSender.phoneNumberId, phoneNumberId))
        )
    ).at(0)
    const values = {
      clubId: input.clubId,
      wabaId: input.wabaId,
      displayPhone: input.displayPhone,
      label: input.label,
    }
    const written = existing
      ? await tx
          .update(whatsappSender)
          .set({ ...values, updatedAt: new Date() })
          .where(eq(whatsappSender.id, existing.id))
          .returning(columns)
      : await tx
          .insert(whatsappSender)
          .values({ ...values, organizationId, phoneNumberId })
          .onConflictDoNothing()
          .returning(columns)
    const sender = written.at(0)
    // The number is another organization's (row-level security hides it).
    if (!sender)
      throw new ApiError(409, "That number is registered to another tenant.")

    try {
      await service.putSender(organizationId, sender.id, {
        phoneNumberId,
        wabaId: input.wabaId,
        displayPhone: input.displayPhone,
        label: input.label,
      })
    } catch (error) {
      if (error instanceof service.ServiceError && error.status === 409)
        throw new ApiError(409, error.message)
      throw error
    }
    return { sender, created: !existing }
  })
}

/**
 * Removes a number, from the service first. The service keeps a number that
 * has sent or received messages (409): its log needs it.
 */
export async function deleteSenderRecord(phoneNumberId: string): Promise<void> {
  const sender = (
    await db
      .select(columns)
      .from(whatsappSender)
      .where(
        and(inOrganization(), eq(whatsappSender.phoneNumberId, phoneNumberId))
      )
  ).at(0)
  if (!sender) throw new ApiError(404, "Sender not found.")
  try {
    await service.deleteSender(organizationScope(), sender.id)
  } catch (error) {
    if (!(error instanceof service.ServiceError)) throw error
    if (error.status === 409) throw new ApiError(409, error.message)
    if (error.status !== 404) throw error
  }
  await db.delete(whatsappSender).where(eq(whatsappSender.id, sender.id))
}

/** The organization's shared number, for Settings → Organización. */
export async function getSharedSender(): Promise<SenderSummary | null> {
  const shared = await db
    .select(columns)
    .from(whatsappSender)
    .where(and(inOrganization(), isNull(whatsappSender.clubId)))
  const first = shared.at(0)
  return first ? summary(first) : null
}
