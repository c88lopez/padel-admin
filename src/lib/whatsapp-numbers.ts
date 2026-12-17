import { parsePhoneNumberFromString } from "libphonenumber-js/max"
import type { CountryCode } from "libphonenumber-js/max"

// Turns the free-text phones customers are saved with into the number
// WhatsApp knows them by: E.164 digits, country code first. A phone without
// a country code is read as a number of the organization's country
// (organization_communications.default_country). Server-side only: the
// library's metadata is large, so client code never imports this module.

/**
 * The digits to send to and to match replies by, or null when the phone
 * isn't a valid number. Argentina's mobiles are 54 9 …: WhatsApp only works
 * on mobiles and identifies them with the 9, which "+54 11 …" or a local
 * "11 …" leaves out (the "15" local prefix is understood).
 */
export function whatsappNumber(
  phone: string,
  defaultCountry: string
): string | null {
  const parsed = parsePhoneNumberFromString(
    phone,
    defaultCountry as CountryCode
  )
  if (!parsed?.isValid()) return null
  const digits = parsed.number.slice(1)
  if (parsed.countryCallingCode === "54" && !digits.startsWith("549"))
    return `549${digits.slice(2)}`
  return digits
}
