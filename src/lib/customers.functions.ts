import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { GENDERS } from "@/lib/customers"
import { birthDateInput } from "@/lib/birth-date"
import { currentClubId, requireClubId } from "@/lib/auth.server"
import { requireActiveActivity } from "@/lib/activities.server"
import { hasPhoneDigits } from "@/lib/person-keys"
import {
  addCustomerToActivity,
  createCustomerRecord,
  deleteCustomerRecord,
  listCustomerRecords,
  removeCustomerFromActivity,
  updateCustomerRecord,
} from "@/lib/customers.server"

export type { CustomerListRecord, CustomerRecord } from "@/lib/customers.server"

// The activity whose list the call is about (players, students…). Omitted, a
// save uses the club's default activity and a list returns every customer.
const activityInput = z.object({ activityId: z.string().min(1).optional() })

const customerInput = activityInput.extend({
  fullName: z.string().min(1),
  email: z.string().email(),
  phone: z.string().min(1).refine(hasPhoneDigits),
  birthDate: birthDateInput,
  gender: z.enum(GENDERS),
  // Required by activities with levels; checked against the activity.
  category: z.string().min(1).nullable(),
})

export const listCustomers = createServerFn({ method: "GET" })
  .validator((data: unknown) => activityInput.parse(data ?? {}))
  .handler(async ({ data }) => {
    const clubId = await currentClubId()
    const activity = data.activityId
      ? await requireActiveActivity(clubId, data.activityId)
      : undefined
    return listCustomerRecords(clubId, activity?.templateKey)
  })

export const createCustomer = createServerFn({ method: "POST" })
  .validator((data: unknown) => customerInput.parse(data))
  .handler(async ({ data: { activityId, ...data } }) =>
    createCustomerRecord(
      await requireClubId("customers:manage"),
      data,
      activityId
    )
  )

export const updateCustomer = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    customerInput.extend({ id: z.string().min(1) }).parse(data)
  )
  .handler(async ({ data: { activityId, ...data } }) =>
    updateCustomerRecord(
      await requireClubId("customers:manage"),
      data,
      activityId
    )
  )

// Puts a customer who already exists (the form found them by name and phone)
// in this activity, with the level chosen there.
export const addCustomerToActivityList = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    z
      .object({
        id: z.string().min(1),
        activityId: z.string().min(1),
        category: z.string().min(1).nullable(),
      })
      .parse(data)
  )
  .handler(async ({ data }) =>
    addCustomerToActivity(
      await requireClubId("customers:manage"),
      data.id,
      data.activityId,
      data.category
    )
  )

// With an activity, takes the customer out of that list in every club
// (deleting them once they're in none); without one, deletes them.
export const deleteCustomer = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    activityInput.extend({ id: z.string().min(1) }).parse(data)
  )
  .handler(async ({ data }) => {
    const clubId = await requireClubId("customers:manage")
    if (!data.activityId) return deleteCustomerRecord(data.id)
    const activity = await requireActiveActivity(clubId, data.activityId)
    return removeCustomerFromActivity(data.id, activity.templateKey)
  })
