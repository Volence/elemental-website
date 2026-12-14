'use client'

import React, { useCallback, useRef } from 'react'
import { AdminPagination, AdminTable, type AdminTableProps } from './AdminTable'
import { useUrlParamState } from './hooks'

export function useListFilter(key: string, initial: string) {
  const [value, setValue] = useUrlParamState(key, initial)
  const [, setPage] = useUrlParamState('page', '1')
  const change = useCallback((next: string) => {
    setValue(next)
    setPage('1')
  }, [setValue, setPage])
  return [value, change] as const
}

export function PagedAdminTable<Row>({ rows, pageSize, ...props }: AdminTableProps<Row> & { pageSize: number }) {
  const [param, setPage] = useUrlParamState('page', '1')
  const top = useRef<HTMLDivElement>(null)
  const last = Math.max(1, Math.ceil(rows.length / pageSize))
  const page = Number.isSafeInteger(Number(param)) ? Math.min(last, Math.max(1, Number(param))) : 1
  const changePage = (next: number) => {
    setPage(String(next))
    top.current?.focus({ preventScroll: true })
    if (top.current && top.current.getBoundingClientRect().top < 0) top.current.scrollIntoView()
  }

  return (
    <div ref={top} tabIndex={-1} style={{ scrollMarginTop: 80 }}>
      <AdminTable {...props} rows={rows.slice((page - 1) * pageSize, page * pageSize)} />
      {last > 1 && <AdminPagination page={page} pageSize={pageSize} total={rows.length} onPage={changePage} />}
    </div>
  )
}
