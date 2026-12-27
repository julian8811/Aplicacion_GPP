import * as React from "react"
import { cn } from "@/lib/utils"

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'default' | 'brand' | 'outline' | 'ghost' | 'destructive'
  size?: 'default' | 'sm' | 'lg' | 'icon'
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = 'default', size = 'default', ...props }, ref) => {
    return (
      <button
        className={cn(
          "inline-flex items-center justify-center rounded-md font-medium transition-all duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal focus-visible:ring-offset-2 focus-visible:ring-offset-background active:translate-y-px disabled:pointer-events-none disabled:opacity-50",
          {
            'default': 'bg-primary text-primary-foreground shadow-sm hover:bg-colmayor-navy-950',
            'brand': 'bg-colmayor-teal-600 text-white shadow-sm hover:bg-colmayor-teal-700',
            'outline': 'border border-border bg-white text-foreground hover:border-colmayor-teal-300 hover:bg-secondary',
            'ghost': 'text-foreground hover:bg-secondary',
            'destructive': 'bg-error text-white shadow-sm hover:bg-error/90',
          }[variant],
          {
            'default': 'h-11 px-5 py-2 text-sm',
            'sm': 'h-10 px-4 text-sm',
            'lg': 'h-12 px-6 text-[15px]',
            'icon': 'h-11 w-11',
          }[size],
          className
        )}
        ref={ref}
        {...props}
      />
    )
  }
)
Button.displayName = "Button"

export { Button }
