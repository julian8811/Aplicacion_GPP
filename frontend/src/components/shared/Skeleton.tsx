interface SkeletonProps {
  isLoading?: boolean
  className?: string
  children?: React.ReactNode
}

export function Skeleton({ isLoading, className = '', children }: SkeletonProps) {
  if (!isLoading) {
    return <>{children}</>
  }

  return (
    <div className={`animate-pulse rounded-md bg-colmayor-navy-100/80 ${className}`}>
      <div className="invisible">{children}</div>
    </div>
  )
}
