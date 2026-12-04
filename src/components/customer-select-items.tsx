import {
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectSeparator,
} from "@/components/ui/select"
import { splitByAccount } from "@/lib/customers"

interface Props {
  customers: { id: string; fullName: string; hasAccount?: boolean }[]
}

/**
 * A customer picker's options: those with a Player login first, under their
 * own heading, then the rest. Without any Players, a plain list.
 */
export function CustomerSelectItems({ customers }: Props) {
  const { players, others } = splitByAccount(customers)
  const items = (list: Props["customers"]) =>
    list.map((c) => (
      <SelectItem key={c.id} value={c.id}>
        {c.fullName}
      </SelectItem>
    ))
  if (players.length === 0) return <>{items(others)}</>
  return (
    <>
      <SelectGroup>
        <SelectLabel>Jugadores con usuario</SelectLabel>
        {items(players)}
      </SelectGroup>
      {others.length > 0 && (
        <>
          <SelectSeparator />
          <SelectGroup>
            <SelectLabel>Otros clientes</SelectLabel>
            {items(others)}
          </SelectGroup>
        </>
      )}
    </>
  )
}
