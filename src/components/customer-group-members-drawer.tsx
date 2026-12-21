import { useCallback, useEffect, useMemo, useState } from "react"
import { IconX } from "@tabler/icons-react"
import { toast } from "sonner"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import {
  Drawer,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer"
import { SideDrawerContent } from "@/components/side-drawer"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { useClubActivities } from "@/hooks/use-activities"
import { activityDisplayName } from "@/lib/activities/templates"
import { filterCustomers } from "@/lib/customer-filter"
import type { CustomerFilter } from "@/lib/customer-filter"
import type { Gender } from "@/lib/customers"
import { errorMessage } from "@/lib/errors"
import { listCustomers } from "@/lib/customers.functions"
import type { CustomerListRecord } from "@/lib/customers.functions"
import {
  addCustomersToGroup,
  listCustomerGroupMembers,
  removeCustomerFromGroup,
} from "@/lib/customer-groups.functions"
import type {
  CustomerGroupMemberRecord,
  CustomerGroupRecord,
} from "@/lib/customer-groups.functions"

// Rendering every row of a big organization would stall the drawer; filtering
// narrows it down.
const MAX_SHOWN = 200
const ALL = "all"

const ageValue = (text: string) => {
  const n = Number.parseInt(text, 10)
  return Number.isNaN(n) ? undefined : n
}

interface Props {
  group: CustomerGroupRecord
  open: boolean
  onOpenChange: (open: boolean) => void
  onChanged?: () => void
}

/**
 * A group's members, and a filtered list of the organization's customers to
 * add (one activity's list at a time, with its levels).
 */
export function CustomerGroupMembersDrawer({
  group,
  open,
  onOpenChange,
  onChanged,
}: Props) {
  const activities = useClubActivities().filter((a) => a.active)
  const [activityId, setActivityId] = useState(activities.at(0)?.id ?? "")
  const [members, setMembers] = useState<CustomerGroupMemberRecord[]>([])
  const [candidates, setCandidates] = useState<CustomerListRecord[]>([])
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [search, setSearch] = useState("")
  const [level, setLevel] = useState(ALL)
  const [gender, setGender] = useState(ALL)
  const [minAge, setMinAge] = useState("")
  const [maxAge, setMaxAge] = useState("")
  const [busy, setBusy] = useState(false)

  const loadMembers = useCallback(async () => {
    setMembers(await listCustomerGroupMembers({ data: { groupId: group.id } }))
  }, [group.id])

  useEffect(() => {
    if (!open) return
    setSelected(new Set())
    loadMembers().catch((error: unknown) =>
      toast.error("No se pudieron cargar los miembros", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
    )
  }, [open, loadMembers])

  useEffect(() => {
    if (!open || !activityId) return
    setLevel(ALL)
    listCustomers({ data: { activityId } })
      .then(setCandidates)
      .catch((error: unknown) =>
        toast.error("No se pudieron cargar los clientes", {
          description: errorMessage(error, "Inténtalo de nuevo."),
        })
      )
  }, [open, activityId])

  const levels = useMemo(
    () =>
      [
        ...new Set(candidates.flatMap((c) => (c.category ? [c.category] : []))),
      ].sort(),
    [candidates]
  )

  const results = useMemo(() => {
    const memberIds = new Set(members.map((m) => m.id))
    const filter: CustomerFilter = {
      search,
      levels: level === ALL ? undefined : [level],
      gender: gender === ALL ? undefined : (gender as Gender),
      minAge: ageValue(minAge),
      maxAge: ageValue(maxAge),
    }
    return filterCustomers(
      candidates.filter((c) => !memberIds.has(c.id)),
      filter,
      new Date()
    )
  }, [candidates, members, search, level, gender, minAge, maxAge])

  const shown = results.slice(0, MAX_SHOWN)
  const allSelected =
    results.length > 0 && results.every((c) => selected.has(c.id))

  function toggle(id: string, checked: boolean) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (checked) next.add(id)
      else next.delete(id)
      return next
    })
  }

  function toggleAll(checked: boolean) {
    setSelected(checked ? new Set(results.map((c) => c.id)) : new Set())
  }

  async function addSelected() {
    const customerIds = results
      .map((c) => c.id)
      .filter((id) => selected.has(id))
    if (customerIds.length === 0) return
    setBusy(true)
    try {
      const { added } = await addCustomersToGroup({
        data: { groupId: group.id, customerIds },
      })
      toast.success(
        added === 1 ? "1 cliente agregado" : `${added} clientes agregados`,
        { description: group.name }
      )
      setSelected(new Set())
      await loadMembers()
      onChanged?.()
    } catch (error) {
      toast.error("No se pudieron agregar los clientes", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
    } finally {
      setBusy(false)
    }
  }

  async function remove(member: CustomerGroupMemberRecord) {
    try {
      await removeCustomerFromGroup({
        data: { groupId: group.id, customerId: member.id },
      })
      setMembers((prev) => prev.filter((m) => m.id !== member.id))
      onChanged?.()
    } catch (error) {
      toast.error("No se pudo quitar del grupo", {
        description: errorMessage(error, "Inténtalo de nuevo."),
      })
    }
  }

  const selectedCount = results.filter((c) => selected.has(c.id)).length

  return (
    <Drawer direction="right" open={open} onOpenChange={onOpenChange}>
      <SideDrawerContent className="data-[vaul-drawer-direction=right]:sm:max-w-lg">
        <DrawerHeader>
          <DrawerTitle>Miembros de {group.name}</DrawerTitle>
          <DrawerDescription>
            Los cambios se aplican en todos los clubes de la organización.
          </DrawerDescription>
        </DrawerHeader>
        <div className="flex flex-1 flex-col gap-6 overflow-y-auto px-4 pb-6">
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">
              En el grupo ({members.length})
            </h3>
            {members.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                Todavía no tiene miembros.
              </p>
            ) : (
              <ul className="flex flex-col divide-y rounded-2xl border">
                {members.map((m) => (
                  <li
                    key={m.id}
                    className="flex items-center justify-between gap-2 px-3 py-2 text-sm"
                  >
                    <span className="min-w-0 truncate">
                      {m.fullName}
                      <span className="ml-2 text-muted-foreground">
                        {m.phone}
                      </span>
                    </span>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-7"
                      aria-label={`Quitar a ${m.fullName}`}
                      onClick={() => void remove(m)}
                    >
                      <IconX className="size-4" />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="flex flex-col gap-3">
            <h3 className="text-sm font-medium">Agregar clientes</h3>
            <div className="grid grid-cols-2 gap-3">
              {activities.length > 1 && (
                <div className="col-span-2 flex flex-col gap-1.5">
                  <Label>Actividad</Label>
                  <Select value={activityId} onValueChange={setActivityId}>
                    <SelectTrigger aria-label="Actividad">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {activities.map((a) => (
                        <SelectItem key={a.id} value={a.id}>
                          {activityDisplayName(a)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="col-span-2 flex flex-col gap-1.5">
                <Label htmlFor="group-member-search">Buscar</Label>
                <Input
                  id="group-member-search"
                  placeholder="Nombre o teléfono"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              {levels.length > 0 && (
                <div className="flex flex-col gap-1.5">
                  <Label>Nivel</Label>
                  <Select value={level} onValueChange={setLevel}>
                    <SelectTrigger aria-label="Nivel">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL}>Todos</SelectItem>
                      {levels.map((l) => (
                        <SelectItem key={l} value={l}>
                          {l}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
              <div className="flex flex-col gap-1.5">
                <Label>Género</Label>
                <Select value={gender} onValueChange={setGender}>
                  <SelectTrigger aria-label="Género">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>Todos</SelectItem>
                    <SelectItem value="Male">Masculino</SelectItem>
                    <SelectItem value="Female">Femenino</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="group-member-min-age">Edad desde</Label>
                <Input
                  id="group-member-min-age"
                  type="number"
                  min={0}
                  value={minAge}
                  onChange={(e) => setMinAge(e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="group-member-max-age">Edad hasta</Label>
                <Input
                  id="group-member-max-age"
                  type="number"
                  min={0}
                  value={maxAge}
                  onChange={(e) => setMaxAge(e.target.value)}
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <label className="flex items-center gap-2 text-sm">
                <Checkbox
                  checked={allSelected}
                  disabled={results.length === 0}
                  onCheckedChange={(c) => toggleAll(c === true)}
                />
                Seleccionar todos ({results.length})
              </label>
              <Button
                size="sm"
                disabled={selectedCount === 0 || busy}
                onClick={() => void addSelected()}
              >
                Agregar ({selectedCount})
              </Button>
            </div>

            {results.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No hay clientes que coincidan.
              </p>
            ) : (
              <ul className="flex flex-col divide-y rounded-2xl border">
                {shown.map((c) => (
                  <li key={c.id}>
                    <label className="flex items-center gap-3 px-3 py-2 text-sm">
                      <Checkbox
                        checked={selected.has(c.id)}
                        onCheckedChange={(v) => toggle(c.id, v === true)}
                        aria-label={c.fullName}
                      />
                      <span className="min-w-0 flex-1 truncate">
                        {c.fullName}
                      </span>
                      {c.category && (
                        <span className="text-muted-foreground">
                          {c.category}
                        </span>
                      )}
                    </label>
                  </li>
                ))}
              </ul>
            )}
            {results.length > MAX_SHOWN && (
              <p className="text-sm text-muted-foreground">
                Se muestran {MAX_SHOWN} de {results.length}. Filtra para ver el
                resto; «Seleccionar todos» incluye a todos.
              </p>
            )}
          </section>
        </div>
      </SideDrawerContent>
    </Drawer>
  )
}
