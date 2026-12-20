import { createFileRoute, redirect } from "@tanstack/react-router"

export const Route = createFileRoute("/_authenticated/communications/")({
  beforeLoad: () => {
    throw redirect({ to: "/communications/conversations" })
  },
})
