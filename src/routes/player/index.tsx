import { createFileRoute } from "@tanstack/react-router"
import { Badge } from "@/components/ui/badge"
import { Card, CardContent } from "@/components/ui/card"
import { endTime } from "@/lib/classes"
import { getPlayerSchedule } from "@/lib/player.functions"
import {
  groupScheduleByDate,
  PLAYER_SCHEDULE_DAYS,
} from "@/lib/player-schedule"
import type { ScheduleItem } from "@/lib/player-schedule"
import { weekdayDateLabel } from "@/lib/recurrence"

export const Route = createFileRoute("/player/")({
  loader: () => getPlayerSchedule(),
  component: PlayerSchedulePage,
})

function ScheduleRow({ item }: { item: ScheduleItem }) {
  const details = [
    item.spaceName,
    item.clubName,
    item.coachName && `con ${item.coachName}`,
  ].filter(Boolean)
  return (
    <li className="flex items-start gap-3 px-4 py-3">
      <span className="w-24 shrink-0 text-sm tabular-nums">
        {item.startTime}–{endTime(item.startTime, item.durationMinutes)}
      </span>
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="flex items-center gap-2 text-sm font-medium">
          {item.kind === "class" ? item.activityName : "Reserva"}
          <Badge variant="outline">
            {item.kind === "class" ? "Clase" : "Reserva"}
          </Badge>
        </span>
        <span className="text-sm text-muted-foreground">
          {details.join(" · ")}
        </span>
      </div>
    </li>
  )
}

function PlayerSchedulePage() {
  const days = groupScheduleByDate(Route.useLoaderData())

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-lg font-medium">Mi agenda</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {`Tus clases y reservas de los próximos ${PLAYER_SCHEDULE_DAYS} días.`}
        </p>
      </div>
      {days.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No tienes clases ni reservas próximas.
        </p>
      ) : (
        days.map((day) => (
          <section key={day.date} className="flex flex-col gap-2">
            <h2 className="text-sm font-medium first-letter:uppercase">
              {weekdayDateLabel(day.date)}
            </h2>
            <Card className="py-0">
              <CardContent className="px-0">
                <ul className="divide-y">
                  {day.items.map((item) => (
                    <ScheduleRow key={`${item.kind}-${item.id}`} item={item} />
                  ))}
                </ul>
              </CardContent>
            </Card>
          </section>
        ))
      )}
    </div>
  )
}
