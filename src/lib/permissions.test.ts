import { describe, expect, it } from "vitest"
import {
  assignsClubs,
  can,
  hasStaffAccess,
  PERMISSIONS,
  reachesEveryClub,
} from "./permissions"

describe("can", () => {
  it("grants Owner and Admin full access", () => {
    for (const role of ["Owner", "Admin"]) {
      expect(can(role, "users:manage")).toBe(true)
      expect(can(role, "settings:manage")).toBe(true)
      expect(can(role, "customers:manage")).toBe(true)
      expect(can(role, "reservations:manage")).toBe(true)
    }
  })

  it("lets Manager manage club data but not users or settings", () => {
    expect(can("Manager", "customers:manage")).toBe(true)
    expect(can("Manager", "reservations:manage")).toBe(true)
    expect(can("Manager", "coaches:manage")).toBe(true)
    expect(can("Manager", "users:manage")).toBe(false)
    expect(can("Manager", "settings:manage")).toBe(false)
  })

  it("limits Front Desk to bookings, customers and inventory", () => {
    expect(can("Front Desk", "customers:manage")).toBe(true)
    expect(can("Front Desk", "reservations:manage")).toBe(true)
    expect(can("Front Desk", "inventory:manage")).toBe(true)
    expect(can("Front Desk", "coaches:manage")).toBe(false)
    expect(can("Front Desk", "users:manage")).toBe(false)
  })

  it("keeps the organization's catalog to Owner and Admin", () => {
    expect(can("Owner", "catalog:manage")).toBe(true)
    expect(can("Admin", "catalog:manage")).toBe(true)
    expect(can("Manager", "catalog:manage")).toBe(false)
    expect(can("Front Desk", "catalog:manage")).toBe(false)
    expect(can("Coach", "catalog:manage")).toBe(false)
  })

  it("limits Coach to managing classes", () => {
    expect(can("Coach", "coaches:manage")).toBe(true)
    expect(can("Coach", "reservations:manage")).toBe(false)
    expect(can("Coach", "users:manage")).toBe(false)
  })

  it("gives Player nothing", () => {
    for (const permission of PERMISSIONS) {
      expect(can("Player", permission)).toBe(false)
    }
  })

  it("denies unknown or missing roles", () => {
    expect(can(undefined, "customers:manage")).toBe(false)
    expect(can(null, "customers:manage")).toBe(false)
    expect(can("", "customers:manage")).toBe(false)
    expect(can("Intern", "customers:manage")).toBe(false)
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
      "Player",
      "owner",
      "",
      null,
      undefined,
    ]) {
      expect(reachesEveryClub(role)).toBe(false)
    }
  })
})

describe("hasStaffAccess", () => {
  it("is true for every staff role", () => {
    for (const role of ["Owner", "Admin", "Manager", "Coach", "Front Desk"]) {
      expect(hasStaffAccess(role)).toBe(true)
    }
  })

  it("is false for Player and unknown values", () => {
    for (const role of ["Player", "Super Admin", "", null, undefined]) {
      expect(hasStaffAccess(role)).toBe(false)
    }
  })
})

describe("assignsClubs", () => {
  it("is true for the staff roles below Admin", () => {
    for (const role of ["Manager", "Coach", "Front Desk"]) {
      expect(assignsClubs(role)).toBe(true)
    }
  })

  it("is false for the every-club roles, Player and unknown values", () => {
    for (const role of ["Owner", "Admin", "Player", "Intern", null]) {
      expect(assignsClubs(role)).toBe(false)
    }
  })
})
