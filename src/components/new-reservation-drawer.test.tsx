import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen, waitFor, within } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { NewReservationDrawer } from "./new-reservation-drawer"
import {
  createReservation,
  createReservationSeries,
  updateReservation,
  updateReservationSeries,
} from "@/lib/reservations.functions"
import { AppError } from "@/lib/errors"
import { resolveActivityConfig } from "@/lib/activities/config"
import { getTemplate } from "@/lib/activities/templates"
import type { ActivityTemplate } from "@/lib/activities/templates"
import type { ActivityRecord } from "@/lib/activities.functions"
import type { SpaceRecord } from "@/lib/spaces.functions"
import type { SeriesScope } from "@/lib/series"

// `vaul` reads computed transforms on pointer events and crashes under jsdom;
// swap the drawer shell for passthroughs so we test the form inside it.
vi.mock("@/components/ui/drawer", () => {
  const Pass = ({ children }: { children?: ReactNode }) => <div>{children}</div>
  return {
    Drawer: Pass,
    DrawerTrigger: Pass,
    DrawerContent: Pass,
    DrawerHeader: Pass,
    DrawerTitle: Pass,
    DrawerFooter: Pass,
    DrawerClose: Pass,
  }
})

vi.mock("@/lib/reservations.functions", () => ({
  createReservation: vi.fn(() => Promise.resolve({})),
  createReservationSeries: vi.fn(() => Promise.resolve({})),
  updateReservation: vi.fn(() => Promise.resolve({})),
  updateReservationSeries: vi.fn(() => Promise.resolve({ saved: true })),
}))

vi.mock("@/lib/customers.functions", () => ({
  listCustomers: vi.fn(() =>
    Promise.resolve([
      { id: "c-1", fullName: "Ana", hasAccount: false },
      { id: "c-2", fullName: "Cata", hasAccount: true },
    ])
  ),
}))

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}))

const padel: ActivityRecord = {
  id: "padel-activity",
  templateKey: "padel",
  name: null,
  active: true,
  sortOrder: 0,
  config: resolveActivityConfig(getTemplate("padel") as ActivityTemplate, {}),
}

const courts: SpaceRecord[] = [
  {
    id: "court-1",
    name: "Court 1",
    type: "court",
    indoor: true,
    active: true,
    sortOrder: 1,
    activityId: "padel-activity",
  },
]

const weeklyOnMonday = {
  frequency: "weekly" as const,
  interval: 1,
  weekdays: [1 as const],
  monthlyBy: null,
  startDate: "2026-03-02",
  until: null,
  count: 6,
  exdates: [],
}

// The second Monday of a weekly series, at 20:00 for 90 minutes.
const seriesBooking = {
  id: "res-2",
  customerName: "Turno Fijo",
  spaceId: "court-1",
  date: new Date(2026, 2, 9),
  time: "20:00",
  duration: "90",
  paymentStatus: "unpaid",
  series: { id: "series-1", rule: weeklyOnMonday },
}

function renderDrawer(
  reservation?: typeof seriesBooking,
  seriesScope?: SeriesScope
) {
  render(
    <NewReservationDrawer
      open
      onOpenChange={vi.fn()}
      courts={courts}
      activities={[padel]}
      reservation={reservation}
      seriesScope={seriesScope}
    />
  )
}

// These tests drive the whole drawer (selects, calendar, dialogs) with
// user-event; the longest ones are slow under the coverage run.
vi.setConfig({ testTimeout: 15_000 })

beforeEach(() => {
  vi.clearAllMocks()
  // Only Date is faked, so the calendar opens on March 2026 and the
  // 12-month count is stable, while user-event's timers stay real.
  vi.useFakeTimers({ toFake: ["Date"] })
  vi.setSystemTime(new Date("2026-03-01T09:00:00"))
})

afterEach(() => {
  vi.useRealTimers()
})

type User = ReturnType<typeof userEvent.setup>

// A booking on Monday 2 March 2026 at 20:00 for 90 minutes.
async function fillBooking(u: User) {
  renderDrawer()
  await u.type(screen.getByLabelText("Jugador"), "Turno Fijo")
  await u.click(screen.getByRole("combobox", { name: "Pista" }))
  await u.click(await screen.findByRole("option", { name: "Pista 1" }))
  await u.click(screen.getByRole("button", { name: "Fecha" }))
  await u.click(
    document.querySelector<HTMLElement>('[data-day="3/2/2026"]') as HTMLElement
  )
  await u.type(screen.getByLabelText("Hora de inicio"), "20:00")
  await u.click(screen.getByRole("combobox", { name: "Duración" }))
  await u.click(await screen.findByRole("option", { name: "1,5 horas" }))
}

async function chooseRepeat(u: User, name: string) {
  await u.click(screen.getByRole("combobox", { name: "Repetir" }))
  await u.click(await screen.findByRole("option", { name }))
}

describe("NewReservationDrawer customer", () => {
  it("suggests the organization's customers, Players with a login first", async () => {
    renderDrawer()
    const input = screen.getByPlaceholderText("Nombre completo")
    const list = document.getElementById(input.getAttribute("list") ?? "")
    await waitFor(() =>
      expect(
        Array.from(list?.querySelectorAll("option") ?? []).map((o) => [
          o.value,
          o.getAttribute("label"),
        ])
      ).toEqual([
        ["Cata", "Jugador con usuario"],
        ["Ana", null],
      ])
    )
  })
})

describe("NewReservationDrawer repeat", () => {
  it("books a single date with its payment when it doesn't repeat", async () => {
    const u = userEvent.setup()
    await fillBooking(u)
    await u.click(screen.getByRole("combobox", { name: "Pago" }))
    await u.click(await screen.findByRole("option", { name: "Pagado" }))
    await u.click(screen.getByRole("button", { name: "Crear reserva" }))
    await waitFor(() =>
      expect(createReservation).toHaveBeenCalledWith({
        data: expect.objectContaining({
          date: "2026-03-02",
          paymentStatus: "paid",
        }),
      })
    )
    expect(createReservationSeries).not.toHaveBeenCalled()
  })

  it("creates a weekly series, every date unpaid", async () => {
    const u = userEvent.setup()
    await fillBooking(u)
    await chooseRepeat(u, "Semanalmente el lunes")
    expect(screen.getByText("Primeros 12 meses: 53 reservas")).toBeVisible()
    expect(
      screen.queryByRole("combobox", { name: "Pago" })
    ).not.toBeInTheDocument()
    expect(screen.getByText("Cada fecha empieza sin pagar.")).toBeVisible()

    await u.click(screen.getByRole("button", { name: "Crear reserva" }))
    await waitFor(() =>
      expect(createReservationSeries).toHaveBeenCalledWith({
        data: {
          spaceId: "court-1",
          customerName: "Turno Fijo",
          startTime: "20:00",
          durationMinutes: 90,
          rule: expect.objectContaining({
            frequency: "weekly",
            weekdays: [1],
            startDate: "2026-03-02",
          }),
        },
      })
    )
    expect(createReservation).not.toHaveBeenCalled()
  })

  it("offers to skip the dates the club is closed", async () => {
    vi.mocked(createReservationSeries).mockRejectedValueOnce(
      // As it arrives from the server: only the message survives.
      new Error(
        new AppError(
          "errors.reservation.seriesClosed",
          "El club está cerrado a esa hora el 2026-03-08.",
          { dates: "2026-03-08", all: "2026-03-08" }
        ).message
      )
    )
    const u = userEvent.setup()
    await fillBooking(u)
    await chooseRepeat(u, "Todos los días")
    await u.click(screen.getByRole("button", { name: "Crear reserva" }))

    const alert = await screen.findByRole("alert")
    expect(alert).toHaveTextContent(
      "El club está cerrado a esa hora en estas fechas:"
    )
    expect(within(alert).getByText("8 de marzo de 2026")).toBeVisible()
    await u.click(
      within(alert).getByRole("button", { name: "Omitir estas fechas" })
    )
    await waitFor(() =>
      expect(createReservationSeries).toHaveBeenLastCalledWith({
        data: expect.objectContaining({
          rule: expect.objectContaining({ exdates: ["2026-03-08"] }),
        }),
      })
    )
  })
})

describe("NewReservationDrawer editing a series' booking", () => {
  async function saveWithScope(u: User, scope: string) {
    await u.click(screen.getByRole("button", { name: "Guardar cambios" }))
    const dialog = await screen.findByRole("alertdialog", {
      name: "Editar reserva recurrente",
    })
    await u.click(within(dialog).getByRole("radio", { name: scope }))
    await u.click(within(dialog).getByRole("button", { name: "Aceptar" }))
  }

  it("saves a payment change on this booking without asking", async () => {
    const u = userEvent.setup()
    renderDrawer(seriesBooking)
    expect(
      screen.getByText("El pago es de cada fecha: cambia solo en esta.")
    ).toBeVisible()
    await u.click(screen.getByRole("combobox", { name: "Pago" }))
    await u.click(await screen.findByRole("option", { name: "Pagado" }))
    await u.click(screen.getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() =>
      expect(updateReservation).toHaveBeenCalledWith({
        data: expect.objectContaining({ id: "res-2", paymentStatus: "paid" }),
      })
    )
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
  })

  it("saves this and following bookings with the rule", async () => {
    const u = userEvent.setup()
    renderDrawer(seriesBooking)
    const time = screen.getByLabelText("Hora de inicio")
    await u.clear(time)
    await u.type(time, "19:00")
    await saveWithScope(u, "Esta reserva y las siguientes")
    await waitFor(() =>
      expect(updateReservationSeries).toHaveBeenCalledWith({
        data: expect.objectContaining({
          id: "res-2",
          scope: "following",
          startTime: "19:00",
          date: "2026-03-09",
          paymentStatus: "unpaid",
          confirmed: false,
          rule: expect.objectContaining({ weekdays: [1], count: 6 }),
        }),
      })
    )
  })

  it("asks before removing bookings, naming the paid ones", async () => {
    vi.mocked(updateReservationSeries).mockResolvedValueOnce({
      saved: false,
      removedReservations: 3,
      removedPaid: 1,
    })
    const u = userEvent.setup()
    renderDrawer(seriesBooking)
    await chooseRepeat(u, "Todos los días")
    await saveWithScope(u, "Todas las reservas")

    const confirm = await screen.findByRole("alertdialog", {
      name: "¿Eliminar reservas?",
    })
    expect(confirm).toHaveTextContent("3, 1 con pago registrado")
    await u.click(
      within(confirm).getByRole("button", { name: "Eliminar y guardar" })
    )
    await waitFor(() =>
      expect(updateReservationSeries).toHaveBeenLastCalledWith({
        data: expect.objectContaining({ scope: "all", confirmed: true }),
      })
    )
  })

  it("edits the whole series from its row, without its payment", async () => {
    const u = userEvent.setup()
    renderDrawer(seriesBooking, "all")
    expect(screen.getByText("Editar serie")).toBeVisible()
    expect(
      screen.queryByRole("combobox", { name: "Pago" })
    ).not.toBeInTheDocument()
    await u.click(screen.getByRole("button", { name: "Guardar cambios" }))
    await waitFor(() =>
      expect(updateReservationSeries).toHaveBeenCalledWith({
        data: expect.objectContaining({
          scope: "all",
          paymentStatus: undefined,
        }),
      })
    )
    expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument()
  })
})
