import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { ConversationStats } from "@/components/conversation-stats"

vi.mock("@tanstack/react-router", () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}))

describe("ConversationStats", () => {
  it("shows the counts and links to the inbox", () => {
    render(
      <ConversationStats
        attentionCount={3}
        contacts={{ total: 12, byDay: [{ day: "lun", contacts: 12 }] }}
      />
    )
    expect(screen.getByText("3")).toBeInTheDocument()
    expect(screen.getByText("12")).toBeInTheDocument()
    expect(
      screen.getByRole("link", { name: "Ver conversaciones" })
    ).toHaveAttribute("href", "/communications/conversations")
  })

  it("keeps the attention count when the service doesn't answer", () => {
    render(<ConversationStats attentionCount={3} contacts={null} />)
    expect(screen.getByText("3")).toBeInTheDocument()
    expect(screen.getByText("No disponible")).toBeInTheDocument()
    expect(
      screen.getByText("El servicio de mensajes no responde.")
    ).toBeInTheDocument()
  })
})
