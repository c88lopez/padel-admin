import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  unique,
} from "drizzle-orm/pg-core"
import { user } from "./auth"
import { oneOf } from "./checks"
import { club } from "./club"
import { customer } from "./customer"
import { organizationId, organizationIsolation } from "./organization-isolation"
import { utcNow } from "./timestamps"
import type { BookingOffer } from "@/lib/assistant-booking"
import { CHANNELS, DIRECTIONS } from "@/lib/conversations"
import type { Channel, Direction } from "@/lib/conversations"

// One customer's chat with one of the organization's senders (a WhatsApp
// number or the Telegram bot), for the inbox. The messages live in the
// communications service; this keeps what the inbox sorts and filters by.
// Organization-scoped: the number and the bot span its clubs, so club_id is data (the
// club the conversation is about, null until known), not the tenant key.
export const conversation = pgTable(
  "conversation",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => crypto.randomUUID()),
    organizationId: organizationId(),
    channel: text("channel").$type<Channel>().notNull(),
    // whatsapp_sender.id or telegram_bot.id: the service's sender id.
    senderId: text("sender_id").notNull(),
    // A phone's digits on WhatsApp, a chat id on Telegram.
    contactId: text("contact_id").notNull(),
    // The WhatsApp or Telegram profile name.
    contactName: text("contact_name").notNull().default(""),
    clubId: text("club_id").references(() => club.id, {
      onDelete: "set null",
    }),
    // Null while no customer has the phone, or several do (a family).
    customerId: text("customer_id").references(() => customer.id, {
      onDelete: "set null",
    }),
    needsAttention: boolean("needs_attention").notNull().default(false),
    // A staff member answers it: the assistant stays out until handed back.
    takenOverAt: timestamp("taken_over_at"),
    takenOverByUserId: text("taken_over_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    lastMessageAt: timestamp("last_message_at"),
    lastMessageText: text("last_message_text").notNull().default(""),
    lastMessageDirection: text("last_message_direction").$type<Direction>(),
    lastInboundAt: timestamp("last_inbound_at"),
    // The inbound message the assistant last took, so a redelivered event or
    // a second replica doesn't answer it again.
    botMessageId: text("bot_message_id"),
    // The assistant's replies in the current hour (its per-conversation cap).
    botWindowStartedAt: timestamp("bot_window_started_at"),
    botRepliesInWindow: integer("bot_replies_in_window").notNull().default(0),
    // The booking the assistant last offered: booked when a later message
    // accepts it.
    botOffer: jsonb("bot_offer").$type<BookingOffer>(),
    createdAt: timestamp("created_at").default(utcNow).notNull(),
    updatedAt: timestamp("updated_at")
      .$defaultFn(() => new Date())
      .notNull(),
  },
  (t) => [
    unique("conversation_sender_contact_unique").on(
      t.organizationId,
      t.senderId,
      t.contactId
    ),
    index("conversation_club_last_message_idx").on(
      t.organizationId,
      t.clubId,
      t.lastMessageAt
    ),
    oneOf("conversation_channel_check", t.channel, CHANNELS),
    oneOf(
      "conversation_last_message_direction_check",
      t.lastMessageDirection,
      DIRECTIONS
    ),
    organizationIsolation(),
  ]
)

export type Conversation = typeof conversation.$inferSelect
