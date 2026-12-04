import { describe, expect, it } from "vitest"
import { splitByAccount } from "./customers"

describe("splitByAccount", () => {
  it("puts customers with a Player login apart, keeping the order", () => {
    const ana = { id: "1", hasAccount: true }
    const ben = { id: "2", hasAccount: false }
    const cai = { id: "3", hasAccount: true }
    const dan = { id: "4", hasAccount: undefined }
    expect(splitByAccount([ana, ben, cai, dan])).toEqual({
      players: [ana, cai],
      others: [ben, dan],
    })
  })

  it("returns empty groups for no customers", () => {
    expect(splitByAccount([])).toEqual({ players: [], others: [] })
  })
})
