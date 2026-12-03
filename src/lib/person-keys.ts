// How the app tells people apart within an organization. Pure, so the server
// and the forms share it.

/**
 * A phone's digits, which identify a coach in the organization (and, with the name, a customer): "+54 11
 * 1234-5678" and "541112345678" are the same person. The `phone_key` column
 * computes the same in Postgres. Empty when the phone has no digits.
 */
export function phoneKey(phone: string): string {
  return phone.replace(/\D/g, "")
}

/** True when the phone has digits to identify someone by. */
export function hasPhoneDigits(phone: string): boolean {
  return phoneKey(phone).length > 0
}

/**
 * A name as it identifies a customer, together with the phone: case and extra
 * spaces don't make a second person, but accents do ("Martín" ≠ "Martin").
 * The `name_key` column computes the same in Postgres.
 */
export function nameKey(name: string): string {
  return name.replace(/\s+/g, " ").trim().toLowerCase()
}
