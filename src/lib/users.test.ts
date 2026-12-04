import { describe, expect, it } from "vitest"
import { isPlayerRole, roleLabel, STAFF_ROLES } from "./users"

describe("roleLabel", () => {
  it("labels stored role values in Spanish", () => {
    expect(roleLabel("Coach")).toBe("Entrenador")
    expect(roleLabel("Front Desk")).toBe("Recepcionista")
    expect(roleLabel("Player")).toBe("Jugador")
  })

  it("passes unknown roles through", () => {
    expect(roleLabel("Janitor")).toBe("Janitor")
  })
})

describe("STAFF_ROLES", () => {
  it("lists every role but Player", () => {
    expect(STAFF_ROLES).toEqual([
      "Owner",
      "Admin",
      "Manager",
      "Coach",
      "Front Desk",
    ])
  })
})

describe("isPlayerRole", () => {
  it("is true only for Player", () => {
    expect(isPlayerRole("Player")).toBe(true)
    expect(isPlayerRole("Coach")).toBe(false)
    expect(isPlayerRole(null)).toBe(false)
  })
})
