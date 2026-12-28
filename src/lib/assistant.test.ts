import { describe, expect, it } from "vitest"
import {
  BOT_CONTEXT_MESSAGES,
  assistantAnswers,
  HANDOFF_REPLY,
  answersLate,
  assistantInstructions,
  isRefusal,
  matchClubs,
  mentionsClub,
  sameName,
  freeStartTimes,
  modelThread,
  promisesStaff,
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
    clubs: [
      {
        name: "Sede Centro",
        address: "Av. Siempre Viva 123",
        phone: "",
        hours: defaultHours(),
        faq: "Una hora cuesta $20.000.",
      },
    ],
  }

  it("describes the club and both FAQs", () => {
    const text = assistantInstructions(base)
    expect(text).toContain("por WhatsApp")
    expect(text).toContain("Club: Sede Centro")
    expect(text).toContain("Dirección: Av. Siempre Viva 123")
    expect(text).not.toContain("Teléfono:")
    expect(text).toContain("Las paletas se alquilan.")
    expect(text).toContain("Una hora cuesta $20.000.")
    expect(text).toContain("El cliente es Ana Gómez.")
    expect(text).not.toContain("varias sedes")
  })

  it("books by itself only when it's allowed to", () => {
    const off = assistantInstructions(base)
    expect(off).toContain("No podés reservar")
    expect(off).not.toContain("createBooking")
    const on = assistantInstructions({ ...base, canBook: true })
    expect(on).toContain("usá createBooking enseguida")
    expect(on).not.toContain("No podés reservar")
    // Still never its place to say it's done.
    expect(on).toContain("Nunca digas que algo quedó reservado")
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

  it("knows every club's details, and keeps each to its club", () => {
    const text = assistantInstructions({
      ...base,
      customers: [],
      clubs: [
        ...base.clubs,
        {
          name: "Sede Norte",
          address: "Ruta 8",
          phone: "11 5555",
          hours: defaultHours(),
          faq: "Una hora cuesta $25.000.",
        },
        {
          name: "Sede Sur",
          address: "",
          phone: "",
          hours: defaultHours(),
          faq: " ",
        },
      ],
    })
    expect(text).toContain("availability busca en todas las sedes")
    expect(text).toContain("- Sede Norte (Ruta 8)")
    expect(text).toContain("nunca elijas la sede por él")
    expect(text).toContain(
      "Preguntas frecuentes de Sede Centro:\nUna hora cuesta $20.000."
    )
    expect(text).toContain(
      "Preguntas frecuentes de Sede Norte:\nUna hora cuesta $25.000."
    )
    expect(text).toContain("Club: Sede Sur")
    expect(text).not.toContain("Preguntas frecuentes de Sede Sur")
    expect(text).toContain("vale solo para esa sede")
    expect(text).toContain("No sabemos quién es el cliente")
  })
})

describe("assistantInstructions on a club's own number", () => {
  const club = (name: string, faq: string) => ({
    name,
    address: "",
    phone: "",
    hours: defaultHours(),
    faq,
  })
  const input = {
    organization: "Padel Norte",
    organizationFaq: "",
    channel: "whatsapp" as const,
    today: "lunes 21/12/2026",
    now: "18:30",
    customers: [],
    homeClub: "Sede Centro",
  }

  it("answers for that club, and still knows the others", () => {
    const text = assistantInstructions({
      ...input,
      clubs: [club("Sede Centro", "$20.000"), club("Sede Norte", "$25.000")],
    })
    expect(text).toContain("escribe al número de Sede Centro")
    expect(text).toContain("para Sede Centro si no nombró otra sede")
    expect(text).not.toContain("availability busca en todas las sedes")
    expect(text).toContain("$25.000")
  })

  it("says nothing of it with a single club", () => {
    expect(
      assistantInstructions({ ...input, clubs: [club("Sede Centro", "")] })
    ).not.toContain("escribe al número")
  })
})

describe("matchClubs", () => {
  const centro = { name: "Sede Centro", address: "Av. Córdoba 1200" }
  const norte = { name: "Sede Norte", address: "Ruta 8 km 40" }
  const clubs = [centro, norte]

  it("finds a club by name or address, whatever the case and accents", () => {
    expect(matchClubs(clubs, "sede norte")).toEqual([norte])
    expect(matchClubs(clubs, "Centro")).toEqual([centro])
    expect(matchClubs(clubs, "cordoba")).toEqual([centro])
    expect(matchClubs(clubs, "ruta 8")).toEqual([norte])
  })

  it("prefers the exact name", () => {
    const annex = { name: "Sede Norte Anexo", address: "" }
    expect(matchClubs([annex, norte], "Sede Norte")).toEqual([norte])
  })

  it("returns every club it may be, or none", () => {
    expect(matchClubs(clubs, "sede")).toEqual(clubs)
    expect(matchClubs(clubs, "Sur")).toEqual([])
    expect(matchClubs(clubs, "  ")).toEqual([])
  })
})

describe("mentionsClub", () => {
  const centro = { name: "Sede Centro", address: "Av. Córdoba 1200" }
  const norte = { name: "Sede Norte", address: "Ruta 8 km 40" }
  const clubs = [centro, norte]

  it("needs a word only that club has", () => {
    const asked = ["Quiero reservar mañana a las 19 en la sede"]
    expect(mentionsClub(clubs, centro, asked)).toBe(false)
    expect(mentionsClub(clubs, centro, ["La de cordoba"])).toBe(true)
    expect(mentionsClub(clubs, norte, ["dale, NORTE"])).toBe(true)
    expect(mentionsClub(clubs, centro, ["dale, norte"])).toBe(false)
  })

  it("knows a two-letter name", () => {
    const x4 = { name: "X4", address: "" }
    expect(mentionsClub([x4, centro], x4, ["Mañana a las 19"])).toBe(false)
    expect(mentionsClub([x4, centro], x4, ["en x4"])).toBe(true)
  })

  it("lets a club that can't be told apart through", () => {
    const twins = [
      { name: "Sede Centro", address: "" },
      { name: "Centro", address: "" },
    ]
    expect(mentionsClub(twins, twins[0], ["hola"])).toBe(true)
  })
})

describe("sameName", () => {
  it("ignores case, accents and spaces", () => {
    expect(sameName("Pádel", " padel ")).toBe(true)
    expect(sameName("Pádel", "Pilates")).toBe(false)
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

describe("promisesStaff", () => {
  it.each([
    "Perfecto, ya lo gestiono con el club para el sábado 26/12 a las 12:00.",
    "Perfecto — el club te va a confirmar por acá.",
    "Perfecto. Voy a pedirlo al club para que te confirmen: sábado 26/12.",
    "Listo, le pasé tu pedido al equipo del club.",
    "Listo, le paso tu pedido a la sede Norte.",
    HANDOFF_REPLY,
  ])("spots a promise: %s", (text) => {
    expect(promisesStaff(text)).toBe(true)
  })

  it.each([
    "El sábado a las 12:00 está libre. ¿Querés que lo pida al club para que te confirmen?",
    "Hay lugar a las 12:00. ¿Querés que se lo pida al club?",
    "El club abre de 08:00 a 23:00.",
    "Te paso los horarios: 12:00 y 12:30.",
    "¡De nada, Ana! Cualquier otra cosa avisame.",
  ])("lets the rest through: %s", (text) => {
    expect(promisesStaff(text)).toBe(false)
  })
})
