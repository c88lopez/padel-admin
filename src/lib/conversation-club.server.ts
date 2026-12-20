import { db } from "@/db"
import { conversation } from "@/db/schema"
import type { Channel } from "@/lib/conversations"

/**
 * Remembers which club wrote last to these contacts on a sender that several
 * clubs use, so their answers land in that club's inbox. Creates the
 * conversations without a message: the inbox lists them once someone writes.
 */
export async function noteOutboundClub(
  channel: Channel,
  senderId: string,
  contactIds: readonly string[],
  clubId: string
): Promise<void> {
  if (contactIds.length === 0) return
  await db
    .insert(conversation)
    .values(
      [...new Set(contactIds)].map((contactId) => ({
        channel,
        senderId,
        contactId,
        clubId,
      }))
    )
    .onConflictDoUpdate({
      target: [
        conversation.organizationId,
        conversation.senderId,
        conversation.contactId,
      ],
      set: { clubId, updatedAt: new Date() },
    })
}
