import { describe, expect, it } from "vitest"
import {
  botAction,
  botTexts,
  CONSENT_PAYLOADS,
  nextConsent,
} from "@/lib/telegram-bot"

const text = (body: string) => ({ kind: "text", body, buttonPayload: null })
const press = (payload: string) => ({
  kind: "button_reply",
  body: "",
  buttonPayload: payload,
})

describe("botAction", () => {
  it("links with the personal link's token", () => {
    expect(botAction(text("/start abc_DEF-1"), false)).toEqual({
      type: "link",
      token: "abc_DEF-1",
    })
    expect(botAction(text("/start@padel_bot abc"), true)).toEqual({
      type: "link",
      token: "abc",
    })
  })

  it("asks an unknown chat for its phone, and tells a known one it's linked", () => {
    expect(botAction(text("/start"), false)).toEqual({ type: "askPhone" })
    expect(botAction(text("hola"), false)).toEqual({ type: "askPhone" })
    expect(botAction(text("/start"), true)).toEqual({ type: "alreadyLinked" })
    expect(
      botAction({ kind: "unsupported", body: "", buttonPayload: null }, false)
    ).toEqual({ type: "askPhone" })
  })

  it("takes a shared phone", () => {
    expect(
      botAction(
        { kind: "contact", body: "5491122223333", buttonPayload: null },
        false
      )
    ).toEqual({ type: "phone", digits: "5491122223333" })
  })

  it("reads consent from the buttons and from BAJA / ALTA", () => {
    expect(botAction(press(CONSENT_PAYLOADS.yes), true)).toMatchObject({
      type: "consent",
      answer: "yes",
    })
    expect(botAction(press(CONSENT_PAYLOADS.no), true)).toMatchObject({
      type: "consent",
      answer: "no",
    })
    expect(botAction(text("Baja!"), true)).toMatchObject({
      type: "consent",
      answer: "optOut",
    })
    expect(botAction(text("alta"), true)).toMatchObject({ answer: "optIn" })
  })

  it("leaves everything else from a linked chat to the inbox", () => {
    expect(botAction(text("¿Hay turno mañana?"), true)).toEqual({
      type: "none",
    })
    expect(botAction(press("confirm:r1"), true)).toEqual({ type: "none" })
  })
})

describe("nextConsent", () => {
  it("never undoes a BAJA with an old No", () => {
    expect(nextConsent("unknown", "yes")).toBe("opted_in")
    expect(nextConsent("opted_in", "no")).toBe("unknown")
    expect(nextConsent("opted_out", "no")).toBe("opted_out")
    expect(nextConsent("opted_in", "optOut")).toBe("opted_out")
    expect(nextConsent("opted_out", "optIn")).toBe("opted_in")
  })
})

describe("botTexts", () => {
  it("greets a family by their first names", () => {
    expect(botTexts.linked("Club Norte", ["Ana Gómez"])).toBe(
      "¡Hola, Ana! Listo: desde ahora Club Norte te escribe por acá."
    )
    expect(
      botTexts.linked("Club Norte", ["Ana Gómez", "Bea Gómez", "Luis Gómez"])
    ).toContain("¡Hola, Ana, Bea y Luis!")
  })
})
