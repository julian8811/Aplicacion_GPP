import { cn } from '@/lib/utils'

interface SliderQuestionProps {
  id: string
  question: string
  context?: string
  value: number
  onChange: (value: number) => void
  disabled?: boolean
}

export function SliderQuestion({ id, question, context, value, onChange, disabled }: SliderQuestionProps) {
  return (
    <div className="mb-4 rounded-lg border border-border bg-white p-4 transition-colors hover:border-colmayor-teal-200">
      <div className="mb-3">
        <label htmlFor={id} className="text-sm font-medium text-foreground">
          {question}
        </label>
        {context && (
          <p className="mt-1 text-xs text-muted-foreground">{context}</p>
        )}
      </div>
      <div className="flex items-center gap-4">
        <input
          type="range"
          id={id}
          min="0"
          max="5"
          value={value}
          onChange={(e) => onChange(Number(e.target.value))}
          disabled={disabled}
          className="h-2 flex-1 cursor-pointer appearance-none rounded-lg bg-colmayor-navy-100 accent-colmayor-teal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-colmayor-teal focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50"
        />
        <div className={cn(
          "flex h-10 w-10 items-center justify-center rounded-full text-sm font-bold",
          value === 0 && "bg-secondary text-muted-foreground",
          value === 1 && "bg-error/10 text-error",
          value === 2 && "bg-colmayor-orange-100 text-colmayor-orange-700",
          value === 3 && "bg-colmayor-yellow-100 text-colmayor-yellow-700",
          value === 4 && "bg-colmayor-lime-100 text-colmayor-lime-800",
          value === 5 && "bg-success/10 text-success"
        )}>
          {value}
        </div>
      </div>
      <div className="mt-2 flex justify-between text-xs text-muted-foreground">
        <span>0 - No cumple</span>
        <span>3 - Cumple parcialmente</span>
        <span>5 - Cumple totalmente</span>
      </div>
    </div>
  )
}
