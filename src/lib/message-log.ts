/**
 * How the app shows the communications service's messages: delivery counts
 * for a broadcast, and the labels of a customer's log. Pure, so the server
 * and the UI share it.
 */

export type MessageStatus =
  | "queued"
  | "sent"
  | "delivered"
  | "read"
  | "failed"
  | "received"

// What padel-admin tags its messages with (metadata.purpose), so the log can
// say what each one was. The inbox, the assistant and reminders add theirs in
// later steps.
export const MESSAGE_PURPOSES = [
  "broadcast",
  "reminder",
  "confirmation",
  "assistant",
  "staff",
  "telegram_bot",
  "keyword",
] as const
export type MessagePurpose = (typeof MESSAGE_PURPOSES)[number]

export const STATUS_LABELS: Record<MessageStatus, string> = {
  queued: "En cola",
  sent: "Enviado",
  delivered: "Entregado",
  read: "Leído",
  failed: "Fallido",
  received: "Recibido",
}

const PURPOSE_LABELS: Record<MessagePurpose, string> = {
  broadcast: "Envío",
  reminder: "Recordatorio",
  confirmation: "Confirmación",
  assistant: "Asistente",
  staff: "Staff",
  telegram_bot: "Bot de Telegram",
  keyword: "Baja / alta",
}

export const CHANNEL_LABELS = {
  whatsapp: "WhatsApp",
  telegram: "Telegram",
} as const

export function messageKindLabel(
  direction: "in" | "out",
  purpose: string | undefined
): string {
  if (direction === "in") return "Respuesta"
  return (MESSAGE_PURPOSES as readonly string[]).includes(purpose ?? "")
    ? PURPOSE_LABELS[purpose as MessagePurpose]
    : "Mensaje"
}

export interface DeliveryCounts {
  total: number
  queued: number
  // Each count includes the later stages: a read message was also sent and
  // delivered.
  sent: number
  delivered: number
  read: number
  failed: number
}

export function deliveryCounts(
  statuses: readonly MessageStatus[]
): DeliveryCounts {
  const counts: DeliveryCounts = {
    total: statuses.length,
    queued: 0,
    sent: 0,
    delivered: 0,
    read: 0,
    failed: 0,
  }
  for (const status of statuses) {
    if (status === "queued") counts.queued++
    if (status === "failed") counts.failed++
    if (status === "sent" || status === "delivered" || status === "read")
      counts.sent++
    if (status === "delivered" || status === "read") counts.delivered++
    if (status === "read") counts.read++
  }
  return counts
}

/** A string value of a message's metadata, or undefined. */
export function metadataString(
  metadata: unknown,
  key: string
): string | undefined {
  if (typeof metadata !== "object" || metadata === null) return undefined
  if (Array.isArray(metadata)) return undefined
  const value = (metadata as Record<string, unknown>)[key]
  return typeof value === "string" ? value : undefined
}
