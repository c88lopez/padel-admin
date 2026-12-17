import { formatUsd, RATES_AS_OF } from "@/lib/whatsapp-pricing"
import type { CostEstimate as Estimate } from "@/lib/whatsapp-pricing"

function messages(n: number) {
  return `${n} ${n === 1 ? "mensaje" : "mensajes"}`
}

/**
 * What Meta would charge for some WhatsApp messages, with what the total
 * leaves out. `label` names the amount ("Costo estimado de Meta").
 */
export function CostEstimate({
  label,
  estimate,
  note,
}: {
  label: string
  estimate: Estimate
  note?: string
}) {
  return (
    <div className="flex flex-col gap-1 text-sm" aria-label={label}>
      <p>
        {label}: <strong>{formatUsd(estimate.total)}</strong> (
        {messages(estimate.priced)})
      </p>
      {estimate.undeliverable > 0 && (
        <p className="text-muted-foreground">
          WhatsApp no entrega promociones a números de Estados Unidos y Canadá:{" "}
          {messages(estimate.undeliverable)} no llegarían.
        </p>
      )}
      {estimate.unpriced > 0 && (
        <p className="text-muted-foreground">
          Sin precio para {messages(estimate.unpriced)} a otros países: no están
          en el total.
        </p>
      )}
      <p className="text-muted-foreground">
        {note ? `${note} ` : ""}Tarifas de lista de Meta en dólares, de{" "}
        {RATES_AS_OF}. Meta cobra aparte y puede cambiarlas.
      </p>
    </div>
  )
}
