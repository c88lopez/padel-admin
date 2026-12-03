// How the app tells people apart within an organization. Pure, so the server
// and the forms share it.

/**
 * A phone's digits, which identify a coach in the organization: "+54 11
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
