import { describe, expect, it } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { ClassAttendeesHover } from "./class-attendees-hover"

const attendees = [
  { id: "p-1", name: "Ana Pérez" },
  { id: "p-2", name: "Ben Díaz" },
]

describe("ClassAttendeesHover", () => {
  it("shows just the count when nobody signed up", async () => {
    const user = userEvent.setup()
    render(<ClassAttendeesHover label="0 / 8" attendees={[]} />)
    await user.hover(screen.getByText("0 / 8"))
    expect(screen.queryByText("Inscriptos")).not.toBeInTheDocument()
  })

  it("lists who signed up on hover, in order", async () => {
    const user = userEvent.setup()
    render(<ClassAttendeesHover label="2 / 8" attendees={attendees} />)
    await user.hover(screen.getByText("2 / 8"))

    expect(await screen.findByText("Inscriptos")).toBeInTheDocument()
    expect(screen.getAllByRole("listitem").map((li) => li.textContent)).toEqual(
      ["Ana Pérez", "Ben Díaz"]
    )
  })

  it("titles the list when given one", async () => {
    const user = userEvent.setup()
    render(
      <ClassAttendeesHover
        label="2"
        attendees={attendees}
        title="Inscriptos el 2026-12-07"
      />
    )
    await user.hover(screen.getByText("2"))
    expect(
      await screen.findByText("Inscriptos el 2026-12-07")
    ).toBeInTheDocument()
  })
})
