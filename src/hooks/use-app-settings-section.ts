import { useRef, useState } from "react"
import { useLoaderData, useRouter } from "@tanstack/react-router"
import { toast } from "sonner"
import { useAppSettings } from "@/lib/app-settings"
import type { AppSettings } from "@/lib/app-settings"
import { updateAppSettings } from "@/lib/app-settings.functions"
import { errorMessage } from "@/lib/errors"

/**
 * A local copy of one section of the active club's settings for a settings
 * page, saved to the server on `commit` (selects, switches) or `flush` (text
 * inputs, on blur).
 *
 * Every save sends the whole section, so saves run one after another: a blur
 * followed by a click would otherwise race, and the older copy could land
 * last. After each save the layout reloads its copy, which the rest of the
 * app reads. The local copy only starts over from the saved values when the
 * club changes or a save fails; resetting it on every reload would wipe a
 * field the user is still typing in.
 */
export function useAppSettingsSection<K extends keyof AppSettings>(section: K) {
  const router = useRouter()
  const saved = useAppSettings()[section]
  const clubId = useLoaderData({
    from: "/_authenticated",
    select: (d) => d.clubContext.activeClubId,
  })
  const [failures, setFailures] = useState(0)
  const source = `${clubId}:${failures}`
  const [local, setLocal] = useState({ source, value: saved })
  if (local.source !== source) setLocal({ source, value: saved })
  const value = local.source === source ? local.value : saved
  const queue = useRef<Promise<void>>(Promise.resolve())

  function persist(next: AppSettings[K]) {
    queue.current = queue.current.then(async () => {
      try {
        await updateAppSettings({ data: { [section]: next } })
        await router.invalidate()
      } catch (error) {
        toast.error("No se pudo guardar la configuración", {
          description: errorMessage(error, "Inténtalo de nuevo."),
        })
        await router.invalidate()
        setFailures((n) => n + 1)
      }
    })
  }

  // Changes the local copy only (typing in an input).
  function update(partial: Partial<AppSettings[K]>) {
    setLocal((prev) => ({ ...prev, value: { ...prev.value, ...partial } }))
  }

  // Replaces the whole section and saves it (restore defaults).
  function replace(next: AppSettings[K]) {
    setLocal({ source, value: next })
    persist(next)
  }

  // Changes the local copy and saves it.
  function commit(partial: Partial<AppSettings[K]>) {
    replace({ ...value, ...partial })
  }

  // Saves the local copy as it is (an input's blur).
  function flush() {
    persist(value)
  }

  return { value, update, commit, flush, replace }
}
