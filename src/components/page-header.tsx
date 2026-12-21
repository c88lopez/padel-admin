import type { ReactNode } from "react"
import { cn } from "@/lib/utils"

/**
 * A page's title and description, with its primary action (usually the
 * "Nuevo …" button) on the right, so it sits in the same place on every page
 * whatever comes between the header and the table. On a narrow screen the
 * action goes below the description, still on the right, so the description
 * doesn't wrap into a thin column beside it.
 *
 * `section` is the smaller heading of a page inside a section (Configuración's
 * pages); a tab that only needs a description leaves `title` out.
 */
export function PageHeader({
  title,
  description,
  action,
  section = false,
}: {
  title?: ReactNode
  description: ReactNode
  action?: ReactNode
  section?: boolean
}) {
  const Heading = section ? "h2" : "h1"
  return (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between sm:gap-4">
      <div className="min-w-0">
        {title && (
          <Heading
            className={
              section ? "text-lg font-medium" : "text-2xl font-semibold"
            }
          >
            {title}
          </Heading>
        )}
        <p className={cn("text-sm text-muted-foreground", title && "mt-1")}>
          {description}
        </p>
      </div>
      {action && <div className="shrink-0 self-end sm:self-auto">{action}</div>}
    </div>
  )
}
