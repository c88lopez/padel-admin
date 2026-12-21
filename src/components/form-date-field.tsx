import { useState } from "react"
import { format } from "date-fns"
import { es } from "react-day-picker/locale"
import { IconCalendar } from "@tabler/icons-react"
import type { Control, FieldPath, FieldValues } from "react-hook-form"
import { Button } from "@/components/ui/button"
import { Calendar } from "@/components/ui/calendar"
import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form"
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover"
import { cn } from "@/lib/utils"

interface Props<T extends FieldValues> {
  control: Control<T>
  name: FieldPath<T>
  label: React.ReactNode
  // Days that can't be picked.
  disabledDates?: (date: Date) => boolean
}

/** A form field whose Date value is picked from a calendar popover. */
export function FormDateField<T extends FieldValues>({
  control,
  name,
  label,
  disabledDates,
}: Props<T>) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field }) => (
        <FormItem>
          <FormLabel>{label}</FormLabel>
          <DatePopover
            value={field.value}
            onChange={field.onChange}
            disabledDates={disabledDates}
          />
          <FormMessage />
        </FormItem>
      )}
    />
  )
}

/** Days before today, for fields that only take today or later. */
export function beforeToday(date: Date) {
  return date < new Date(new Date().setHours(0, 0, 0, 0))
}

interface DatePopoverProps {
  value?: Date
  onChange: (date: Date | undefined) => void
  disabledDates?: (date: Date) => boolean
}

function DatePopover({ value, onChange, disabledDates }: DatePopoverProps) {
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
          selected={value}
          onSelect={(date) => {
            onChange(date)
            setOpen(false)
          }}
          disabled={disabledDates}
        />
      </PopoverContent>
    </Popover>
  )
}
