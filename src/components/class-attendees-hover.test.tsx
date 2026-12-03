import { beforeEach, describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ClassAttendeesHover } from "./class-attendees-hover"
import { listClassAttendees } from "@/lib/classes.functions"

vi.mock("@/lib/classes.functions", () => ({
  listClassAttendees: vi.fn(() =>
    Promise.resolve([
      { customerId: "p-1", fullName: "Ana Pérez", signedUpAt: new Date() },
      { customerId: "p-2", fullName: "Ben Díaz", signedUpAt: new Date() },
    ])
  ),
}))

describe("ClassAttendeesHover", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("shows just the count when nobody signed up", () => {
    render(<ClassAttendeesHover classId="c-1" label="0 / 8" count={0} />)
    expect(screen.getByText("0 / 8")).toBeInTheDocument()
    expect(screen.queryByRole("button")).not.toBeInTheDocument()
  })

  it("lists who signed up on hover", async () => {
    const user = userEvent.setup()
    render(<ClassAttendeesHover classId="c-1" label="2 / 8" count={2} />)
    await user.hover(screen.getByText("2 / 8"))

    expect(await screen.findByText("Ana Pérez")).toBeInTheDocument()
    expect(screen.getByText("Ben Díaz")).toBeInTheDocument()
    expect(screen.getByText("Inscriptos")).toBeInTheDocument()
    expect(listClassAttendees).toHaveBeenCalledWith({
      data: { classId: "c-1" },
    })
  })

  it("titles the list when given one", async () => {
    const user = userEvent.setup()
    render(
      <ClassAttendeesHover
        classId="c-1"
        label="2"
        count={2}
        title="Inscriptos el 2026-12-07"
      />
    )
    await user.hover(screen.getByText("2"))
    expect(
      await screen.findByText("Inscriptos el 2026-12-07")
    ).toBeInTheDocument()
  })

  it("says so when the names can't load", async () => {
    vi.mocked(listClassAttendees).mockRejectedValueOnce(new Error("down"))
    const user = userEvent.setup()
    render(<ClassAttendeesHover classId="c-1" label="2" count={2} />)
    await user.hover(screen.getByText("2"))
    expect(
      await screen.findByText("No se pudieron cargar los inscriptos.")
    ).toBeInTheDocument()
  })
})
