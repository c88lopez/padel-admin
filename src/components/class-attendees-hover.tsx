import {
  HoverCard,
  HoverCardContent,
  HoverCardTrigger,
} from "@/components/ui/hover-card"
import type { ClassAttendeeName } from "@/lib/classes.functions"

interface Props {
  // What the row shows, e.g. "2 / 8".
  label: string
  // Who signed up, loaded with the class so the card opens without waiting.
  attendees: ClassAttendeeName[]
  // Above the names, e.g. which class of a series they're for.
  title?: string
}

/** A class's sign-up count that lists who signed up on hover. */
export function ClassAttendeesHover({ label, attendees, title }: Props) {
  if (attendees.length === 0) return <>{label}</>

  return (
    <HoverCard openDelay={200}>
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
        <ul className="flex max-h-64 flex-col gap-1 overflow-y-auto">
          {attendees.map(({ id, name }) => (
            <li key={id}>{name}</li>
          ))}
        </ul>
      </HoverCardContent>
    </HoverCard>
  )
}
