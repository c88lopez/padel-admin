import { useLoaderData } from "@tanstack/react-router"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"

/**
 * The clubs whose details can fill a message, and the one to start with: the
 * only one, when there's a single club.
 */
export function useMessageClubs() {
  const clubs = useLoaderData({
    from: "/_authenticated",
    select: (d) => d.clubContext.clubs,
  })
  return { clubs, onlyClubId: clubs.length === 1 ? clubs[0].id : "" }
}

/** Picks the club whose name, address and phone fill a template. */
export function ClubSelect({
  id,
  clubs,
  value,
  onChange,
  className,
}: {
  id?: string
  clubs: readonly { id: string; name: string }[]
  value: string
  onChange: (clubId: string) => void
  className?: string
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger
        id={id}
        aria-label={id ? undefined : "Club"}
        className={className}
      >
        <SelectValue placeholder="Elegí el club" />
      </SelectTrigger>
      <SelectContent>
        {clubs.map((club) => (
          <SelectItem key={club.id} value={club.id}>
            {club.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
