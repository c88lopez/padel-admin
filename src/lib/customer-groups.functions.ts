import { createServerFn } from "@tanstack/react-start"
import { z } from "zod"
import { requireCommunications } from "@/lib/communication-settings.server"
import {
  addCustomerGroupMembers,
  createCustomerGroupRecord,
  deleteCustomerGroupRecord,
  listCustomerGroupMemberRecords,
  listCustomerGroupRecords,
  removeCustomerGroupMember,
  updateCustomerGroupRecord,
} from "@/lib/customer-groups.server"

export type {
  CustomerGroupMemberRecord,
  CustomerGroupRecord,
} from "@/lib/customer-groups.server"

// The organization's customer groups (Comunicaciones → Grupos).

const groupInput = z.object({
  name: z.string().trim().min(1).max(80),
  description: z.string().trim().max(300),
})
const groupId = z.object({ groupId: z.string().min(1) })

export const listCustomerGroups = createServerFn({ method: "GET" }).handler(
  async () => {
    await requireCommunications()
    return listCustomerGroupRecords()
  }
)

export const createCustomerGroup = createServerFn({ method: "POST" })
  .validator((data: unknown) => groupInput.parse(data))
  .handler(async ({ data }) => {
    await requireCommunications()
    return createCustomerGroupRecord(data)
  })

export const updateCustomerGroup = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    groupInput.extend({ id: z.string().min(1) }).parse(data)
  )
  .handler(async ({ data: { id, ...input } }) => {
    await requireCommunications()
    return updateCustomerGroupRecord(id, input)
  })

export const deleteCustomerGroup = createServerFn({ method: "POST" })
  .validator((data: unknown) => z.object({ id: z.string().min(1) }).parse(data))
  .handler(async ({ data }) => {
    await requireCommunications()
    return deleteCustomerGroupRecord(data.id)
  })

export const listCustomerGroupMembers = createServerFn({ method: "GET" })
  .validator((data: unknown) => groupId.parse(data))
  .handler(async ({ data }) => {
    await requireCommunications()
    return listCustomerGroupMemberRecords(data.groupId)
  })

export const addCustomersToGroup = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    groupId
      .extend({ customerIds: z.array(z.string().min(1)).min(1).max(1000) })
      .parse(data)
  )
  .handler(async ({ data }) => {
    await requireCommunications()
    return addCustomerGroupMembers(data.groupId, data.customerIds)
  })

export const removeCustomerFromGroup = createServerFn({ method: "POST" })
  .validator((data: unknown) =>
    groupId.extend({ customerId: z.string().min(1) }).parse(data)
  )
  .handler(async ({ data }) => {
    await requireCommunications()
    return removeCustomerGroupMember(data.groupId, data.customerId)
  })
