import type { ReactNode } from "react"

/**
 * A page's title and description, with its primary action (usually the
 * "Nuevo …" button) on the right, so it sits in the same place on every page
 * whatever comes between the header and the table.
 */
export function PageHeader({
  title,
  description,
  action,
}: {
  title: ReactNode
  description: ReactNode
  action?: ReactNode
}) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold">{title}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}
