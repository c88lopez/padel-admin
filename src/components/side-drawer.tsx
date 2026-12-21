import { IconX } from "@tabler/icons-react"
import { Button } from "@/components/ui/button"
import { DrawerClose, DrawerContent } from "@/components/ui/drawer"
import { cn } from "@/lib/utils"

// The app's right-side drawers. On a phone a side panel leaves a strip of the
// page that's too narrow to use and too easy to tap by mistake, so below `sm`
// it takes the whole screen. With no page left around it to tap, it gets its
// own large close button.
export function SideDrawerContent({
  className,
  children,
  ...props
}: React.ComponentProps<typeof DrawerContent>) {
  return (
    <DrawerContent
      className={cn(
        "max-sm:p-0 max-sm:before:inset-0 max-sm:before:rounded-none max-sm:before:border-0 max-sm:data-[vaul-drawer-direction=right]:w-full max-sm:[&_[data-slot=drawer-header]]:pr-16",
        className
      )}
      {...props}
    >
      <DrawerClose asChild>
        <Button
          variant="ghost"
          size="icon-lg"
          className="absolute top-2 right-2 z-10 size-12 sm:hidden"
          aria-label="Cerrar panel"
        >
          <IconX className="size-6" />
        </Button>
      </DrawerClose>
      {children}
    </DrawerContent>
  )
}
