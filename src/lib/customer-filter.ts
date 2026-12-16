/**
 * Filters a customer list for picking group members: by name or phone, level,
 * gender and age. Pure, so the group editor filters what it already loaded.
 */

import { ageOn } from "@/lib/birth-date"
import { phoneKey } from "@/lib/person-keys"
import type { Gender } from "@/lib/customers"

export interface FilterableCustomer {
  fullName: string
  phone: string
  gender: Gender
  birthDate: string | null
  category: string | null
}

export interface CustomerFilter {
  search?: string
  levels?: readonly string[]
  gender?: Gender
  minAge?: number
  maxAge?: number
}

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Mn}/gu, "")
    .toLowerCase()

function matchesSearch(customer: FilterableCustomer, search: string): boolean {
  const query = fold(search.trim())
  if (!query) return true
  if (fold(customer.fullName).includes(query)) return true
  const digits = phoneKey(search)
  return !!digits && phoneKey(customer.phone).includes(digits)
}

function matchesAge(
  customer: FilterableCustomer,
  { minAge, maxAge }: CustomerFilter,
  today: Date
): boolean {
  if (minAge == null && maxAge == null) return true
  // Without a birth date the age is unknown, so an age filter leaves them out.
  if (!customer.birthDate) return false
  const age = ageOn(customer.birthDate, today)
  return (minAge == null || age >= minAge) && (maxAge == null || age <= maxAge)
}

export function filterCustomers<T extends FilterableCustomer>(
  customers: readonly T[],
  filter: CustomerFilter,
  today: Date
): T[] {
  return customers.filter(
    (c) =>
      matchesSearch(c, filter.search ?? "") &&
      (!filter.levels?.length ||
        (c.category !== null && filter.levels.includes(c.category))) &&
      (!filter.gender || c.gender === filter.gender) &&
      matchesAge(c, filter, today)
  )
}
