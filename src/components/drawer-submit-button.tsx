import { Button } from "@/components/ui/button"
import type { SubmitStatus } from "@/hooks/use-submit-lifecycle"

interface DrawerSubmitButtonProps {
  status: SubmitStatus
  progress: number
  label: string
  savingLabel?: string
  successLabel?: string
  // Without one it submits its form; with one it's a plain button.
  onClick?: () => void
  disabled?: boolean
}

export function DrawerSubmitButton({
  status,
  progress,
  label,
  savingLabel,
  successLabel,
  onClick,
  disabled = false,
}: DrawerSubmitButtonProps) {
  const busy = status === "submitting" || status === "success"
  return (
    <Button
      type={onClick ? "button" : "submit"}
      onClick={onClick}
      disabled={busy || disabled}
      className="relative overflow-hidden"
    >
      {busy && (
        <span
          aria-hidden
          className="absolute inset-y-0 left-0 bg-primary-foreground/25 transition-all duration-300 ease-out"
          style={{ width: `${progress}%` }}
        />
      )}
      <span className="relative z-10 flex items-center gap-2">
        {status === "submitting"
          ? (savingLabel ?? "Guardando…")
          : status === "success"
            ? (successLabel ?? "Guardado")
            : label}
      </span>
    </Button>
  )
}
