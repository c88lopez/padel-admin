import { describe, expect, it } from "vitest"
import { can, PERMISSIONS, reachesEveryClub } from "./permissions"

describe("can", () => {
  it("grants Owner and Admin full access", () => {
    for (const role of ["Owner", "Admin"]) {
      expect(can(role, "users:manage")).toBe(true)
      expect(can(role, "settings:manage")).toBe(true)
      expect(can(role, "players:manage")).toBe(true)
      expect(can(role, "reservations:manage")).toBe(true)
    }
  })

  it("lets Manager manage club data but not users or settings", () => {
    expect(can("Manager", "players:manage")).toBe(true)
    expect(can("Manager", "reservations:manage")).toBe(true)
    expect(can("Manager", "coaches:manage")).toBe(true)
    expect(can("Manager", "users:manage")).toBe(false)
    expect(can("Manager", "settings:manage")).toBe(false)
  })

  it("limits Front Desk to bookings, players and inventory", () => {
    expect(can("Front Desk", "players:manage")).toBe(true)
    expect(can("Front Desk", "reservations:manage")).toBe(true)
    expect(can("Front Desk", "inventory:manage")).toBe(true)
    expect(can("Front Desk", "coaches:manage")).toBe(false)
    expect(can("Front Desk", "users:manage")).toBe(false)
  })

  it("limits Coach to managing classes", () => {
    expect(can("Coach", "coaches:manage")).toBe(true)
    expect(can("Coach", "reservations:manage")).toBe(false)
    expect(can("Coach", "users:manage")).toBe(false)
  })

  it("denies unknown or missing roles", () => {
    expect(can(undefined, "players:manage")).toBe(false)
    expect(can(null, "players:manage")).toBe(false)
    expect(can("", "players:manage")).toBe(false)
    expect(can("Intern", "players:manage")).toBe(false)
  })

  it("has no role that bypasses the matrix", () => {
    // The removed platform role, and any other unknown one, gets nothing.
    for (const permission of PERMISSIONS) {
      expect(can("Super Admin", permission)).toBe(false)
    }
    expect(PERMISSIONS).not.toContain("clubs:manage")
  })
})

describe("reachesEveryClub", () => {
  it("is true for Owner and Admin", () => {
    expect(reachesEveryClub("Owner")).toBe(true)
    expect(reachesEveryClub("Admin")).toBe(true)
  })

  it("is false for the assigned-club roles and unknown values", () => {
    for (const role of [
      "Manager",
      "Coach",
      "Front Desk",
      "owner",
      "",
      null,
      undefined,
    ]) {
      expect(reachesEveryClub(role)).toBe(false)
    }
  })
})
