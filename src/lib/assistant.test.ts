import { describe, expect, it } from "vitest"
import {
  BOT_CONTEXT_MESSAGES,
  assistantAnswers,
  HANDOFF_REPLY,
  answersLate,
  assistantInstructions,
  isRefusal,
  freeStartTimes,
  modelThread,
  openingHoursText,
} from "@/lib/assistant"
import { defaultHours } from "@/lib/reservation-settings"

describe("modelThread", () => {
  it("maps the customer to the user and everything sent to them to the assistant", () => {
    expect(
      modelThread([
        { direction: "in", body: "Hola" },
        { direction: "out", body: "¡Hola! ¿En qué te ayudo?" },
        { direction: "in", body: "¿Hay pista hoy?" },
      ])
    ).toEqual([
      { role: "user", content: "Hola" },
      { role: "assistant", content: "¡Hola! ¿En qué te ayudo?" },
      { role: "user", content: "¿Hay pista hoy?" },
    ])
  })

  it("starts at the customer's first message and skips empty ones", () => {
    expect(
      modelThread([
        { direction: "out", body: "Promo de verano" },
        { direction: "in", body: "  " },
        { direction: "in", body: "¿Cuánto sale?" },
      ])
    ).toEqual([{ role: "user", content: "¿Cuánto sale?" }])
    expect(modelThread([{ direction: "out", body: "Hola" }])).toEqual([])
  })

  it("is empty unless the customer's text is last", () => {
    const earlier = [
      { direction: "in" as const, body: "Hola" },
      { direction: "out" as const, body: "¡Hola! ¿En qué te ayudo?" },
    ]
    expect(modelThread(earlier)).toEqual([])
    expect(modelThread([...earlier, { direction: "in", body: "" }])).toEqual([])
  })

  it("keeps only the latest messages", () => {
    const messages = Array.from({ length: 30 }, (_, i) => ({
      direction: "in" as const,
      body: `m${i}`,
    }))
    const thread = modelThread(messages)
    expect(thread).toHaveLength(BOT_CONTEXT_MESSAGES)
    expect(thread.at(-1)?.content).toBe("m29")
  })
})

describe("assistantAnswers", () => {
  it("takes text with something in it", () => {
    expect(assistantAnswers({ kind: "text", body: "Hola" })).toBe(true)
    expect(assistantAnswers({ kind: "text", body: "  " })).toBe(false)
    expect(assistantAnswers({ kind: "unsupported", body: "" })).toBe(false)
    expect(assistantAnswers({ kind: "contact", body: "Ana" })).toBe(false)
  })
})

describe("freeStartTimes", () => {
  const hours = { open: "18:00", close: "21:00", closed: false }

  it("offers every step where a space is free for the whole length", () => {
    expect(
      freeStartTimes({
        hours,
        step: 30,
        duration: 90,
        spaces: [
          { busy: [{ startTime: "18:00", durationMinutes: 60 }] },
          { busy: [{ startTime: "19:30", durationMinutes: 90 }] },
        ],
      })
    ).toEqual([
      { time: "18:00", spaces: 1 },
      { time: "19:00", spaces: 1 },
      { time: "19:30", spaces: 1 },
    ])
  })

  it("leaves out times before the earliest bookable one", () => {
    expect(
      freeStartTimes({
        hours,
        step: 60,
        duration: 60,
        notBeforeMinutes: 19 * 60 + 15,
        spaces: [{ busy: [] }, { busy: [] }],
      })
    ).toEqual([{ time: "20:00", spaces: 2 }])
  })

  it("is empty on a closed day, and reads a midnight close", () => {
    expect(
      freeStartTimes({
        hours: { ...hours, closed: true },
        step: 60,
        duration: 60,
        spaces: [{ busy: [] }],
      })
    ).toEqual([])
    expect(
      freeStartTimes({
        hours: { open: "22:00", close: "00:00", closed: false },
        step: 60,
        duration: 60,
        spaces: [{ busy: [] }],
      })
    ).toEqual([
      { time: "22:00", spaces: 1 },
      { time: "23:00", spaces: 1 },
    ])
  })
})

describe("openingHoursText", () => {
  it("lists every day, closed ones too", () => {
    const text = openingHoursText(defaultHours())
    expect(text).toContain("Lunes: 08:00 a 23:00")
    expect(text).toContain("Domingo: cerrado")
  })
})

describe("assistantInstructions", () => {
  const base = {
    organization: "Padel Norte",
    organizationFaq: "Las paletas se alquilan.",
    channel: "whatsapp" as const,
    today: "lunes 21/12/2026",
    now: "18:30",
    customers: ["Ana Gómez"],
  }

  it("describes the club and both FAQs", () => {
    const text = assistantInstructions({
      ...base,
      club: {
        name: "Sede Centro",
        address: "Av. Siempre Viva 123",
        phone: "",
        hours: defaultHours(),
        faq: "Una hora cuesta $20.000.",
      },
    })
    expect(text).toContain("por WhatsApp")
    expect(text).toContain("Club: Sede Centro")
    expect(text).toContain("Dirección: Av. Siempre Viva 123")
    expect(text).not.toContain("Teléfono:")
    expect(text).toContain("Las paletas se alquilan.")
    expect(text).toContain("Una hora cuesta $20.000.")
    expect(text).toContain("El cliente es Ana Gómez.")
  })

  it("says when a message answered late was written", () => {
    expect(assistantInstructions(base)).not.toContain("lo respondés recién")
    const text = assistantInstructions({
      ...base,
      writtenAt: "domingo 20/12/2026 a las 16:07",
    })
    expect(text).toContain(
      "El último mensaje del cliente lo escribió el domingo 20/12/2026 a las 16:07"
    )
  })

  it("asks which club first on a shared number", () => {
    const text = assistantInstructions({
      ...base,
      customers: [],
      clubs: [
        { name: "Sede Centro", address: "" },
        { name: "Sede Norte", address: "Ruta 8" },
      ],
    })
    expect(text).toContain("chooseClub")
    expect(text).toContain("- Sede Norte (Ruta 8)")
    expect(text).toContain("No sabemos quién es el cliente")
  })
})

describe("answersLate", () => {
  const sent = new Date("2026-12-23T15:07:00Z")

  it("is late past 15 minutes", () => {
    expect(answersLate(sent, new Date("2026-12-23T15:20:00Z"))).toBe(false)
    expect(answersLate(sent, new Date("2026-12-23T15:23:00Z"))).toBe(true)
  })
})

describe("isRefusal", () => {
  it("spots a model's canned refusal", () => {
    expect(isRefusal("I'm sorry, but I cannot assist with that request.")).toBe(
      true
    )
    expect(isRefusal("I can’t help with that.")).toBe(true)
  })

  it("lets a Spanish answer through", () => {
    expect(isRefusal("¡Hola! Sí, mañana hay lugar a las 19.")).toBe(false)
    expect(isRefusal(HANDOFF_REPLY)).toBe(false)
  })
})
