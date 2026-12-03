import type { ReactNode } from 'react'

export default function DisclosureSummary({ children }: { children: ReactNode }) {
  return (
    <summary className="ws-disclosure">
      <span aria-hidden="true" className="ws-chevron" />
      {children}
    </summary>
  )
}
