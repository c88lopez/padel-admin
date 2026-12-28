import { and, eq, isNull, lt, or, sql } from "drizzle-orm"
import { db } from "@/db"
import { botUsage, conversation } from "@/db/schema"
import { BOT_REPLIES_PER_HOUR } from "@/lib/assistant"
import { getOrganizationCommunicationsRecord } from "@/lib/communication-settings.server"
import { organizationTimeZone } from "@/lib/organization-clubs.server"
import { organizationScope } from "@/lib/organization-scope.server"
import { todayInZone } from "@/lib/tz"

// The assistant's limits, counted in Postgres: the app runs several replicas,
// so a counter in memory wouldn't hold. Each claim checks and counts in one
// statement, so two messages at once can't both pass the last place.

const HOUR_MS = 60 * 60 * 1000

/**
 * Counts one assistant reply in the conversation's hour, or false when it
 * has had BOT_REPLIES_PER_HOUR already.
 */
export async function claimConversationReply(
  conversationId: string,
  now = new Date()
): Promise<boolean> {
  const hourAgo = new Date(now.getTime() - HOUR_MS)
  const expired = or(
    isNull(conversation.botWindowStartedAt),
    lt(conversation.botWindowStartedAt, hourAgo)
  )
  const rows = await db
    .update(conversation)
    .set({
      botRepliesInWindow: sql`CASE WHEN ${expired} THEN 1 ELSE ${conversation.botRepliesInWindow} + 1 END`,
      // The column holds UTC wall time; pg would send the Date in the
      // process's zone, which ::timestamp alone would keep as is.
      botWindowStartedAt: sql`CASE WHEN ${expired} THEN (${now.toISOString()}::timestamptz AT TIME ZONE 'UTC') ELSE ${conversation.botWindowStartedAt} END`,
    })
    .where(
      and(
        eq(conversation.id, conversationId),
        or(expired, lt(conversation.botRepliesInWindow, BOT_REPLIES_PER_HOUR))
      )
    )
    .returning({ id: conversation.id })
  return rows.length > 0
}

/** The organization's calendar day, which the daily cap counts. */
async function usageDay(now: Date): Promise<string> {
  return todayInZone(await organizationTimeZone(), now)
}

/** Counts one reply in the organization's day, or false at its limit. */
export async function claimDailyReply(
  limit: number,
  now = new Date()
): Promise<boolean> {
  const rows = await db
    .insert(botUsage)
    .values({
      organizationId: organizationScope(),
      day: await usageDay(now),
      replies: 1,
    })
    .onConflictDoUpdate({
      target: [botUsage.organizationId, botUsage.day],
      set: { replies: sql`${botUsage.replies} + 1` },
      setWhere: lt(botUsage.replies, limit),
    })
    .returning({ replies: botUsage.replies })
  return rows.length > 0
}

/** Adds a reply's tokens to the organization's day. */
export async function addBotTokens(
  tokens: number,
  now = new Date()
): Promise<void> {
  if (tokens <= 0) return
  await db
    .insert(botUsage)
    .values({
      organizationId: organizationScope(),
      day: await usageDay(now),
      tokens,
    })
    .onConflictDoUpdate({
      target: [botUsage.organizationId, botUsage.day],
      set: { tokens: sql`${botUsage.tokens} + ${tokens}` },
    })
}

export interface BotUsageToday {
  replies: number
  limit: number
}

/** The assistant's replies today, against its daily limit. */
export async function botUsageToday(): Promise<BotUsageToday> {
  const [day, settings] = await Promise.all([
    usageDay(new Date()),
    getOrganizationCommunicationsRecord(),
  ])
  const rows = await db
    .select({ replies: botUsage.replies })
    .from(botUsage)
    .where(
      and(
        eq(botUsage.organizationId, organizationScope()),
        eq(botUsage.day, day)
      )
    )
  return { replies: rows.at(0)?.replies ?? 0, limit: settings.botDailyLimit }
}
