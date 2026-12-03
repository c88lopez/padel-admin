import { useState } from "react"
import { format } from "date-fns"
import { es } from "react-day-picker/locale"
import { IconCalendar } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import { FormControl } from "@/components/ui/form"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { EARLIEST_BIRTH_YEAR } from "@/lib/birth-date"
import { cn } from "@/lib/utils"

interface Props {
  value?: Date
  onChange: (date: Date | undefined) => void
}

// A birth date picker for a react-hook-form FormItem. Month and year are
// dropdowns, since a birth date is usually decades back from today.
export function BirthDatePicker({ value, onChange }: Props) {
  const today = new Date()
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FormControl>
          <Button
            variant="outline"
            className={cn(
              "w-full justify-start text-left font-normal",
              !value && "text-muted-foreground"
            )}
          >
            <IconCalendar className="mr-2 size-4" />
            {value ? format(value, "PPP", { locale: es }) : "Elige una fecha"}
          </Button>
        </FormControl>
      </PopoverTrigger>
      <PopoverContent className="w-auto p-0" align="start">
        <Calendar
          mode="single"
          locale={es}
          captionLayout="dropdown"
          startMonth={new Date(EARLIEST_BIRTH_YEAR, 0)}
          endMonth={today}
          defaultMonth={value ?? new Date(today.getFullYear() - 30, 0)}
          disabled={{ after: today }}
          selected={value}
          onSelect={(date) => {
            onChange(date)
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
