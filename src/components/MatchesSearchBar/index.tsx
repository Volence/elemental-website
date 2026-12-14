'use client'

import { useState, useTransition, useEffect, useRef } from 'react'
import { useRouter } from 'next/navigation'
import { Search, X } from 'lucide-react'

interface MatchesSearchBarProps {
  initialQuery?: string
}

export function MatchesSearchBar({ initialQuery = '' }: MatchesSearchBarProps) {
  const router = useRouter()
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  const input = useRef<HTMLInputElement>(null)
  const [searchQuery, setSearchQuery] = useState(initialQuery)
  const [isPending, startTransition] = useTransition()

  useEffect(() => {
    const sync = () => {
      clearTimeout(timer.current)
      setSearchQuery(new URLSearchParams(window.location.search).get('q') ?? '')
    }
    window.addEventListener('popstate', sync)
    return () => {
      clearTimeout(timer.current)
      window.removeEventListener('popstate', sync)
    }
  }, [])

  const handleSearch = (value: string) => {
    setSearchQuery(value)
    clearTimeout(timer.current)
    const run = () => {
      const params = new URLSearchParams(window.location.search)
      if (value.trim()) params.set('q', value.trim())
      else params.delete('q')
      params.delete('page')
      startTransition(() => {
        router.replace(params.size ? `/matches?${params}` : '/matches', { scroll: false })
      })
    }
    if (value.trim()) timer.current = setTimeout(run, 250)
    else run()
  }

  return (
    <div className="mb-8">
      <div className="relative max-w-2xl mx-auto">
        <div className="relative">
          <Search aria-hidden="true" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
          <input
            type="text"
            ref={input}
            aria-label="Search matches"
            placeholder="Search matches by team, opponent, region, league..."
            value={searchQuery}
            onChange={(e) => handleSearch(e.target.value)}
            className="w-full pl-12 pr-12 py-3 rounded-xl border border-border bg-card text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary focus:border-transparent transition-all"
          />
          {searchQuery && (
            <button
              onClick={() => {
                handleSearch('')
                input.current?.focus()
              }}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
              aria-label="Clear search"
            >
              <X className="w-5 h-5" />
            </button>
          )}
        </div>
        {isPending && (
          <div className="mt-2 text-sm text-muted-foreground text-center">
            Searching...
          </div>
        )}
      </div>
    </div>
  )
}
