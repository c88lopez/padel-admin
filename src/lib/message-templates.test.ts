import { describe, expect, it } from "vitest"
import {
  isSendable,
  metaTemplateName,
  categoryFor,
  isSystemPurpose,
  previewTemplate,
  renderTemplate,
  SYSTEM_TEMPLATE_DEFAULTS,
  templateBodyErrors,
  templateButtons,
  templateVariables,
  TEMPLATE_BODY_MAX_LENGTH,
  toMetaBody,
  variablesFor,
  usesClubDetails,
} from "@/lib/message-templates"

describe("templateVariables", () => {
  it("lists each variable once, in order of first appearance", () => {
    expect(
      templateVariables("Hola {cliente}, en {club}. Chau {cliente} de { club }")
    ).toEqual(["cliente", "club"])
  })

  it("is empty without variables", () => {
    expect(templateVariables("Hola a todos")).toEqual([])
  })
})

describe("templateBodyErrors", () => {
  it("accepts a valid broadcast", () => {
    expect(
      templateBodyErrors("Hola {cliente}, novedades en {club}.", "broadcast")
    ).toEqual([])
  })

  it("refuses an empty body", () => {
    expect(templateBodyErrors("   ", "broadcast")).toEqual([
      "El mensaje no puede estar vacío.",
    ])
  })

  it("refuses unknown variables", () => {
    expect(templateBodyErrors("Hola {nombre} y chau", "broadcast")).toContain(
      "La variable {nombre} no existe."
    )
  })

  it("refuses booking variables outside reservation templates", () => {
    expect(
      templateBodyErrors("Hola, te esperamos el {fecha} temprano", "broadcast")
    ).toContain("La variable {fecha} no se puede usar en este tipo.")
    expect(
      templateBodyErrors(
        "Hola, te esperamos el {fecha} temprano",
        "reservation_reminder"
      )
    ).toEqual([])
  })

  it("refuses stray braces", () => {
    expect(templateBodyErrors("Hola {cliente, chau", "broadcast")).toContain(
      "Hay una llave { o } sin cerrar."
    )
    expect(templateBodyErrors("Hola } chau", "broadcast")).toContain(
      "Hay una llave { o } sin cerrar."
    )
  })

  it("refuses a variable at the start or the end", () => {
    expect(templateBodyErrors("{cliente}, hola", "broadcast")).toContain(
      "El mensaje no puede empezar con una variable."
    )
    expect(templateBodyErrors("Hola {cliente}  ", "broadcast")).toContain(
      "El mensaje no puede terminar con una variable."
    )
  })

  it("refuses a body over Meta's limit", () => {
    expect(
      templateBodyErrors("a".repeat(TEMPLATE_BODY_MAX_LENGTH + 1), "broadcast")
    ).toContain(
      `El mensaje no puede superar los ${TEMPLATE_BODY_MAX_LENGTH} caracteres.`
    )
  })

  it("accepts every system default", () => {
    for (const { body, purpose } of SYSTEM_TEMPLATE_DEFAULTS)
      expect(templateBodyErrors(body, purpose)).toEqual([])
  })
})

describe("renderTemplate", () => {
  it("fills known variables and leaves the rest", () => {
    expect(
      renderTemplate("Hola {cliente}, {otro} en { club }.", {
        cliente: "Ana",
        club: "Centro",
      })
    ).toBe("Hola Ana, {otro} en Centro.")
  })

  it("previews with the example values", () => {
    expect(previewTemplate("Hola {cliente}.")).toBe("Hola Lucía Gómez.")
  })
})

describe("usesClubDetails", () => {
  it("is true only for a body with a club's variable", () => {
    expect(
      usesClubDetails("Hola {cliente}, estamos en { direccion } hoy")
    ).toBe(true)
    expect(usesClubDetails("Hola {cliente}, hay novedades")).toBe(false)
  })
})

describe("toMetaBody", () => {
  it("numbers variables by first appearance and reuses the number", () => {
    expect(toMetaBody("Hola {cliente}, en {club}. Chau {cliente}.")).toEqual({
      text: "Hola {{1}}, en {{2}}. Chau {{1}}.",
      variables: ["cliente", "club"],
      examples: ["Lucía Gómez", "Club Centro"],
    })
  })
})

describe("purposes", () => {
  it("marks the reservation templates as system ones, with utility category", () => {
    expect(isSystemPurpose("reservation_reminder")).toBe(true)
    expect(isSystemPurpose("broadcast")).toBe(false)
    expect(categoryFor("reservation_reminder", "marketing")).toBe("utility")
    expect(categoryFor("broadcast", "marketing")).toBe("marketing")
  })

  it("gives only the reminder its confirm and cancel buttons", () => {
    expect(templateButtons("reservation_reminder")).toEqual([
      "Confirmar",
      "Cancelar",
    ])
    expect(templateButtons("broadcast")).toEqual([])
  })

  it("limits broadcasts to club variables", () => {
    expect(variablesFor("broadcast")).not.toContain("fecha")
    expect(variablesFor("reservation_reminder")).toContain("reservado_por")
  })
})

describe("metaTemplateName", () => {
  const id = "3f2a9c1e-7b4d-4e2f-9a1b-0c2d3e4f5a6b"

  it("simplifies the name to Meta's characters and adds part of the id", () => {
    expect(metaTemplateName("Promo de Verano ¡2x1!", id)).toBe(
      "promo_de_verano_2x1_3f2a9c1e"
    )
  })

  it("drops accents", () => {
    expect(metaTemplateName("Cancelación recibida", id)).toBe(
      "cancelacion_recibida_3f2a9c1e"
    )
  })

  it("names a template without usable characters", () => {
    expect(metaTemplateName("¡¡¡", id)).toBe("plantilla_3f2a9c1e")
  })

  it("keeps names within a reasonable length", () => {
    const name = metaTemplateName("a ".repeat(100), id)
    expect(name.length).toBeLessThanOrEqual(49)
    expect(name).toMatch(/^[a-z0-9_]+$/)
  })
})

describe("isSendable", () => {
  it("is true only for approved templates", () => {
    expect(isSendable("approved")).toBe(true)
    expect(isSendable("pending")).toBe(false)
    expect(isSendable("draft")).toBe(false)
  })
})
