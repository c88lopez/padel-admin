import { useState } from "react"
import { Label } from "@/components/ui/label"
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select"
import { formatCurrency } from "@/lib/app-settings"
import { stockCategoryLabel } from "@/lib/inventory"
import type { ImportableClub, ImportableStockItem } from "@/lib/inventory"

interface Props {
  clubs: ImportableClub[]
  onPick: (item: ImportableStockItem, club: ImportableClub) => void
}

/** Picks one of another club's items to copy into the new-item form. */
export function ImportStockItemPicker({ clubs, onPick }: Props) {
  const [clubId, setClubId] = useState(clubs[0]?.id ?? "")
  const club = clubs.find((c) => c.id === clubId)

  return (
    <div className="flex flex-col gap-3 rounded-md border p-3">
      {clubs.length > 1 && (
        <div className="flex flex-col gap-2">
          <Label htmlFor="import-club">Club</Label>
          <Select value={clubId} onValueChange={setClubId}>
            <SelectTrigger id="import-club">
              <SelectValue placeholder="Selecciona un club" />
            </SelectTrigger>
            <SelectContent>
              {clubs.map((c) => (
                <SelectItem key={c.id} value={c.id}>
                  {c.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="flex flex-col gap-2">
        <Label htmlFor="import-item">
          {clubs.length > 1 ? "Artículo" : `Artículo de ${club?.name ?? ""}`}
        </Label>
        <Select
          key={clubId}
          onValueChange={(id) => {
            const item = club?.items.find((i) => i.id === id)
            if (club && item) onPick(item, club)
          }}
        >
          <SelectTrigger id="import-item">
            <SelectValue placeholder="Selecciona un artículo" />
          </SelectTrigger>
          <SelectContent>
            {club?.items.map((item) => (
              <SelectItem key={item.id} value={item.id}>
                {`${item.name} · ${stockCategoryLabel(item.category)} · ${formatCurrency(item.price)}`}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}
