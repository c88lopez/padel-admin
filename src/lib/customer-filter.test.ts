import { describe, expect, it } from "vitest"
import { filterCustomers } from "@/lib/customer-filter"
import type { FilterableCustomer } from "@/lib/customer-filter"

const today = new Date(2026, 11, 15)

const ana: FilterableCustomer = {
  fullName: "Ana Martínez",
  phone: "+54 11 1234-5678",
  gender: "Female",
  birthDate: "1990-03-01",
  category: "D6",
}
const bruno: FilterableCustomer = {
  fullName: "Bruno Díaz",
  phone: "11 9999 0000",
  gender: "Male",
  birthDate: "2010-06-10",
  category: "C5",
}
const carla: FilterableCustomer = {
  fullName: "Carla Ruiz",
  phone: "11 2222 3333",
  gender: "Female",
  birthDate: null,
  category: null,
}
const all = [ana, bruno, carla]

describe("filterCustomers", () => {
  it("returns everyone without filters", () => {
    expect(filterCustomers(all, {}, today)).toEqual(all)
  })

  it("searches names without case or accents, and phone digits", () => {
    expect(filterCustomers(all, { search: "martinez" }, today)).toEqual([ana])
    expect(filterCustomers(all, { search: "DÍAZ" }, today)).toEqual([bruno])
    expect(filterCustomers(all, { search: "1234-56" }, today)).toEqual([ana])
  })

  it("filters by level, leaving out customers without one", () => {
    expect(filterCustomers(all, { levels: ["C5", "D6"] }, today)).toEqual([
      ana,
      bruno,
    ])
  })

  it("filters by gender", () => {
    expect(filterCustomers(all, { gender: "Female" }, today)).toEqual([
      ana,
      carla,
    ])
  })

  it("filters by age, inclusive, leaving out unknown birth dates", () => {
    expect(filterCustomers(all, { minAge: 18 }, today)).toEqual([ana])
    expect(filterCustomers(all, { maxAge: 18 }, today)).toEqual([bruno])
    expect(filterCustomers(all, { minAge: 18, maxAge: 36 }, today)).toEqual([
      ana,
    ])
  })
})
