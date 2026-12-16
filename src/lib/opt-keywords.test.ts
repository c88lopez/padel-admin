import { describe, expect, it } from "vitest"
import { normalizeReply, optKeyword } from "@/lib/opt-keywords"

describe("normalizeReply", () => {
  it("trims, lowercases and drops accents, punctuation and emoji", () => {
    expect(normalizeReply("  Baja!! ")).toBe("baja")
    expect(normalizeReply("No   más mensajes 🛑")).toBe("no mas mensajes")
    expect(normalizeReply("¡ALTA!")).toBe("alta")
  })
})

describe("optKeyword", () => {
  it("recognizes opt-outs however they're written", () => {
    for (const reply of ["BAJA", "  baja!! ", "Stop.", "Stop 🛑", "STOP!!!"])
      expect(optKeyword(reply)).toBe("opt_out")
    expect(optKeyword("Cancelar suscripción")).toBe("opt_out")
    expect(optKeyword("no más mensajes")).toBe("opt_out")
  })

  it("recognizes opt-ins", () => {
    expect(optKeyword("Alta")).toBe("opt_in")
    expect(optKeyword("suscribirme!")).toBe("opt_in")
  })

  it("only matches the whole message", () => {
    expect(optKeyword("no me quiero dar de baja")).toBeNull()
    expect(optKeyword("stop it please")).toBeNull()
    expect(optKeyword("alta la cancha")).toBeNull()
  })

  it("leaves cancelling a booking to the bot", () => {
    expect(optKeyword("cancelar")).toBeNull()
    expect(optKeyword("Cancelar")).toBeNull()
  })
})
