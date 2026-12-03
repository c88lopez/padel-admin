import { describe, expect, it } from "vitest"
import { render, screen } from "@testing-library/react"
import userEvent from "@testing-library/user-event"
import { PasswordInput } from "./password-input"

describe("PasswordInput", () => {
  it("hides the value until the eye button is pressed", async () => {
    render(<PasswordInput aria-label="Clave" defaultValue="secreto" />)
    const input = screen.getByLabelText("Clave")
    expect(input).toHaveAttribute("type", "password")

    await userEvent.click(
      screen.getByRole("button", { name: "Mostrar contraseña" })
    )
    expect(input).toHaveAttribute("type", "text")
    expect(input).toHaveValue("secreto")

    await userEvent.click(
      screen.getByRole("button", { name: "Ocultar contraseña" })
    )
    expect(input).toHaveAttribute("type", "password")
  })

  it("doesn't submit the form it sits in", async () => {
    let submitted = false
    render(
      <form
        onSubmit={(e) => {
          e.preventDefault()
          submitted = true
        }}
      >
        <PasswordInput aria-label="Clave" />
      </form>
    )
    await userEvent.click(
      screen.getByRole("button", { name: "Mostrar contraseña" })
    )
    expect(submitted).toBe(false)
  })
})
