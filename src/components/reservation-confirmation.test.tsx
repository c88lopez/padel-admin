import { render, screen } from "@testing-library/react"
import { describe, expect, it, vi } from "vitest"
import { ConfirmationSection } from "@/components/reservation-confirmation"
import { TooltipProvider } from "@/components/ui/tooltip"

vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: React.ReactNode }) => (
    <a href="/communications/conversations">{children}</a>
  ),
}))

const declined = {
  hasCustomer: true,
  conversationId: "c1",
  confirmation: {
    status: "declined" as const,
    requestedAt: new Date(2026, 11, 14, 12, 0),
    response: "No puedo, me lesioné",
    respondedAt: new Date(2026, 11, 14, 18, 32),
  },
}
const show = (props: Partial<Parameters<typeof ConfirmationSection>[0]> = {}) =>
  render(
    <TooltipProvider>
      <ConfirmationSection reservation={declined} showConversation {...props} />
    </TooltipProvider>
  )

describe("ConfirmationSection", () => {
  it("shows when it was asked and what the customer answered", () => {
    show()
    expect(screen.getByText("Rechazada")).toBeInTheDocument()
    expect(screen.getByText(/Se le pidió el 14 dic 12:00/)).toBeInTheDocument()
    expect(
      screen.getByText("Respondió «No puedo, me lesioné» el 14 dic 18:32")
    ).toBeInTheDocument()
    expect(screen.getByText("Ver conversación")).toBeInTheDocument()
  })

  it("hides the conversation from who can't open the inbox", () => {
    show({ showConversation: false })
    expect(screen.queryByText("Ver conversación")).not.toBeInTheDocument()
  })

  it("says why a booking without a customer gets no reminder", () => {
    show({
      reservation: {
        hasCustomer: false,
        conversationId: null,
        confirmation: {
          status: null,
          requestedAt: null,
          response: null,
          respondedAt: null,
        },
      },
    })
    expect(screen.getByText("Sin pedir")).toBeInTheDocument()
    expect(screen.getByText(/No recibe recordatorios/)).toBeInTheDocument()
  })
})
