import { Link } from "@tanstack/react-router"
import { IconUsers, IconMessageExclamation } from "@tabler/icons-react"
import { Bar, BarChart, CartesianGrid, XAxis, YAxis } from "recharts"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart"
import type { ChartConfig } from "@/components/ui/chart"
import type { ContactsThisWeek } from "@/lib/conversations.functions"

const chartConfig: ChartConfig = {
  contacts: { label: "Contactos", color: "var(--chart-1)" },
}

/** The dashboard's inbox cards, organization-wide like the inbox itself. */
export function ConversationStats({
  attentionCount,
  contacts,
}: {
  attentionCount: number
  // Null when the messages service doesn't answer.
  contacts: ContactsThisWeek | null
}) {
  return (
    <section
      aria-label="Conversaciones"
      className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4"
    >
      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">
            Necesitan atención
          </CardTitle>
          <CardDescription>Conversaciones de la organización</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center gap-4 pt-2">
          <div className="flex size-12 items-center justify-center rounded-lg bg-muted">
            <IconMessageExclamation className="size-6 text-muted-foreground" />
          </div>
          <div>
            <p className="text-4xl font-bold">{attentionCount}</p>
            <Link
              to="/communications/conversations"
              className="text-sm text-muted-foreground underline underline-offset-4"
            >
              Ver conversaciones
            </Link>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm font-medium">
            Contactos que escribieron
          </CardTitle>
          <CardDescription>Esta semana</CardDescription>
        </CardHeader>
        <CardContent className="flex items-center gap-4 pt-2">
          <div className="flex size-12 items-center justify-center rounded-lg bg-muted">
            <IconUsers className="size-6 text-muted-foreground" />
          </div>
          <div>
            <p className="text-4xl font-bold">{contacts?.total ?? "—"}</p>
            <p className="text-sm text-muted-foreground">
              {contacts ? "contactos" : "No disponible"}
            </p>
          </div>
        </CardContent>
      </Card>

      <Card className="md:col-span-2">
        <CardHeader>
          <CardTitle className="text-sm font-medium">
            Contactos por día de la semana
          </CardTitle>
          <CardDescription>
            Cuántos escribieron cada día, esta semana
          </CardDescription>
        </CardHeader>
        <CardContent>
          {contacts ? (
            <ChartContainer config={chartConfig} className="h-[120px] w-full">
              <BarChart
                data={contacts.byDay}
                margin={{ top: 4, right: 4, left: -20, bottom: 0 }}
              >
                <CartesianGrid vertical={false} strokeDasharray="3 3" />
                <XAxis dataKey="day" tickLine={false} axisLine={false} />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  allowDecimals={false}
                />
                <ChartTooltip content={<ChartTooltipContent />} />
                <Bar
                  dataKey="contacts"
                  fill="var(--chart-1)"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ChartContainer>
          ) : (
            <p className="py-8 text-center text-sm text-muted-foreground">
              El servicio de mensajes no responde.
            </p>
          )}
        </CardContent>
      </Card>
    </section>
  )
}
