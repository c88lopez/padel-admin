import { useEffect, useState } from "react"
import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card"
import { listClassAttendees } from "@/lib/classes.functions"

interface Props {
  classId: string
  // What the row shows, e.g. "2 / 8".
  label: string
  count: number
  // Above the names, e.g. which class of a series they're for.
  title?: string
}

type Names =
  | { status: "loading" }
  | { status: "ready"; names: { id: string; name: string }[] }
  | {
      status: "error"
    }

/**
 * A class's sign-up count that lists who signed up on hover. The names load
 * each time it opens, so they're current after sign-ups elsewhere.
 */
export function ClassAttendeesHover({ classId, label, count, title }: Props) {
  const [open, setOpen] = useState(false)
  const [names, setNames] = useState<Names>({ status: "loading" })

  useEffect(() => {
    if (!open) return
    let current = true
    setNames({ status: "loading" })
    listClassAttendees({ data: { classId } })
      .then((rows) => {
        if (current) {
          setNames({
            status: "ready",
            names: rows.map((r) => ({ id: r.customerId, name: r.fullName })),
          })
        }
      })
      .catch(() => {
        if (current) setNames({ status: "error" })
      })
    return () => {
      current = false
    }
  }, [open, classId])

  if (count === 0) return <>{label}</>

  return (
    <HoverCard open={open} onOpenChange={setOpen} openDelay={200}>
      <HoverCardTrigger asChild>
        <span
          tabIndex={0}
          className="cursor-default underline decoration-muted-foreground/50 decoration-dotted underline-offset-4"
        >
          {label}
        </span>
      </HoverCardTrigger>
      <HoverCardContent align="start" className="w-60">
        <p className="mb-2 font-medium">{title ?? "Inscriptos"}</p>
        {names.status === "loading" && (
          <p className="text-muted-foreground">Cargando…</p>
        )}
        {names.status === "error" && (
          <p className="text-muted-foreground">
            No se pudieron cargar los inscriptos.
          </p>
        )}
        {names.status === "ready" && (
          <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto">
            {names.names.map(({ id, name }) => (
              <li key={id}>{name}</li>
            ))}
          </ul>
        )}
      </HoverCardContent>
    </HoverCard>
  )
}
