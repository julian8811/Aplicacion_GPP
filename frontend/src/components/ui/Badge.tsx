import * as React from "react"
import { cn } from "@/lib/utils"

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: 'default' | 'success' | 'warning' | 'error' | 'secondary' | 'info'
}

const Badge = React.forwardRef<HTMLSpanElement, BadgeProps>(
  ({ className, variant = 'default', ...props }, ref) => {
    return (
      <span
        ref={ref}
        className={cn(
          "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-bold uppercase tracking-wide",
          {
            'default': 'bg-primary/10 text-primary border border-primary/20',
            'success': 'bg-colmayor-teal-50 text-colmayor-teal-800 border border-colmayor-teal-200',
            'warning': 'bg-warning/10 text-warning border border-warning/25',
            'error': 'bg-error/10 text-error border border-error/25',
            'secondary': 'bg-secondary text-muted-foreground border border-border',
            'info': 'bg-info/10 text-info border border-info/25',
          }[variant],
          className
        )}
        {...props}
      />
    )
  }
)
Badge.displayName = "Badge"

export { Badge }
