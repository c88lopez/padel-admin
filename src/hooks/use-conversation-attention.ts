import { createContext, useContext } from "react"
import { usePolled } from "@/hooks/use-polled"
import {
  getConversationAttention,
  getContactsThisWeek,
} from "@/lib/conversations.functions"
import type {
  ConversationAttention,
  ContactsThisWeek,
} from "@/lib/conversations.functions"

// How often an open page looks for conversations that need staff, and the
// dashboard for new messages. Loaders only run on navigation, and a hand-off
// has to show while someone sits on one page.
const REFRESH_MS = 5_000

const fetchAttention = () => getConversationAttention()
const fetchContacts = () => getContactsThisWeek()

/** The organization's conversations needing attention, kept up to date. */
export function useConversationAttention(
  loaded: ConversationAttention,
  // Whether this user has an inbox at all; without one nothing is polled.
  enabled: boolean
): ConversationAttention {
  return usePolled(loaded, fetchAttention, REFRESH_MS, enabled)
}

/**
 * How many people wrote this week, kept up to date. Null until the messages
 * service first answers.
 */
export function useContactsThisWeek(
  loaded: ContactsThisWeek | null,
  enabled: boolean
): ContactsThisWeek | null {
  return usePolled(loaded, fetchContacts, REFRESH_MS, enabled)
}

// The layout's polled value, for the pages inside it. Null for whoever has no
// inbox.
const AttentionContext = createContext<ConversationAttention | null>(null)

export const ConversationAttentionProvider = AttentionContext.Provider

/** The layout's attention, or null when this user has no inbox. */
export function useInboxAttention(): ConversationAttention | null {
  return useContext(AttentionContext)
}
