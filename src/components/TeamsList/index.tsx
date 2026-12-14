'use client'

import React, { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Plus, Shield } from 'lucide-react'
import { useAccess } from '@/access/useAccess'
import {
  AdminPage,
  AdminPageHeader,
  PagedAdminTable,
  fetchAllDocs,
  Avatar,
  Badge,
  ErrorState,
  SearchInput,
  EMPTY,
  formatNumber,
  formatRelative,
  getPersonLabel,
  useListFilter,
} from '@/admin-kit'
import type { AdminTableColumn, SortDirection } from '@/admin-kit'
import { getTierFromRating } from '@/utilities/tierColors'
import { filterTeams, sortTeams, teamStaffNames, type TeamRow, type TeamSortKey } from './filters'

const REGIONS = ['NA', 'EMEA', 'SA', 'OCE', 'SEA', 'APAC', 'China', 'Other'] as const
const PAGE_SIZE = 50

/**
 * Teams list on the kit, replacing Payload's default list plus five injected
 * add-ons (assigned-teams banner, manager info, read-only styles, cell
 * alignment fixes and a click interceptor that rewrote row links).
 */
export default function TeamsListView() {
  const { access } = useAccess()
  const [teams, setTeams] = useState<TeamRow[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [search, setSearch] = useListFilter('q', '')
  const [region, setRegion] = useListFilter('region', 'all')
  const [status, setStatus] = useListFilter('status', 'active')
  const [sortKey, setSortKey] = useListFilter('sort', 'name')
  const [sortDir, setSortDir] = useListFilter('dir', 'asc')

  const canCreate = access?.canManagePeople ?? false
  const assignedIds = useMemo(() => (access ? [...access.teamIds] : []), [access])
  const scope = canCreate ? '' : assignedIds.join(',')

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      if (!canCreate && !scope) {
        setTeams([])
        return
      }
      const where = scope ? `&where[id][in]=${scope}` : ''
      setTeams(await fetchAllDocs<TeamRow>(`/api/teams?depth=1&sort=name${where}`))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load teams')
    } finally {
      setLoading(false)
    }
  }, [canCreate, scope])

  useEffect(() => {
    void load()
  }, [load])

  const visible = useMemo(
    () =>
      sortTeams(
        filterTeams(teams, { search, region, status, onlyIds: null }),
        sortKey as TeamSortKey,
        sortDir as SortDirection,
      ),
    [teams, search, region, status, sortKey, sortDir],
  )

  const onSort = (key: string, direction: SortDirection) => {
    setSortKey(key)
    setSortDir(direction)
  }

  const columns: AdminTableColumn<TeamRow>[] = [
    {
      key: 'name',
      header: 'Team',
      sortable: true,
      render: (t) => (
        <span className="teams-list__team">
          <Avatar src={typeof t.logo === 'object' && t.logo ? t.logo.url ?? null : null} name={t.name} size={32} />
          <span className="teams-list__name">
            <span>{t.name}</span>
            {t.slug && <span className="teams-list__slug">/{t.slug}</span>}
          </span>
        </span>
      ),
    },
    { key: 'region', header: 'Region', sortable: true, render: (t) => (t.region ? <Badge uppercase>{t.region}</Badge> : <span className="pug-list__muted">{EMPTY}</span>) },
    {
      key: 'rating',
      header: 'Rating',
      sortable: true,
      nowrap: true,
      render: (t) => {
        if (!t.rating) return <span className="pug-list__muted">{EMPTY}</span>
        const tier = getTierFromRating(t.rating)
        return (
          <span className="teams-list__tier" style={{ borderColor: tier.borderColor, color: tier.borderColor }}>
            {t.rating}
          </span>
        )
      },
    },
    {
      key: 'roster',
      header: 'Roster',
      align: 'right',
      sortable: true,
      hideOnMobile: true,
      render: (t) => {
        const players = t.roster?.length ?? 0
        const subs = t.subs?.length ?? 0
        return (
          <span title={`${players} players, ${subs} subs`}>
            {formatNumber(players)}
            {subs > 0 && <span className="pug-list__muted"> +{subs}</span>}
          </span>
        )
      },
    },
    {
      key: 'staff',
      header: 'Staff',
      hideOnMobile: true,
      render: (t) => {
        const names = teamStaffNames(t, (p) => getPersonLabel(p as Parameters<typeof getPersonLabel>[0]))
        return names.length ? names.join(', ') : <span className="pug-list__muted">{EMPTY}</span>
      },
    },
    {
      key: 'league',
      header: 'FaceIt',
      hideOnMobile: true,
      render: (t) =>
        t.currentFaceitLeague && typeof t.currentFaceitLeague === 'object' ? t.currentFaceitLeague.name : <span className="pug-list__muted">{EMPTY}</span>,
    },
    {
      key: 'active',
      header: 'Status',
      nowrap: true,
      render: (t) => (t.active === false ? <Badge tone="warning">Inactive</Badge> : <Badge tone="success" dot>Active</Badge>),
    },
    { key: 'updatedAt', header: 'Updated', sortable: true, hideOnMobile: true, nowrap: true, render: (t) => formatRelative(t.updatedAt) },
  ]

  return (
    <AdminPage width="default" className="teams-list">
      <AdminPageHeader
        title="Teams"
        subtitle={loading ? 'Loading teams' : `${formatNumber(visible.length)} of ${formatNumber(teams.length)} teams`}
        icon={<Shield size={22} />}
        breadcrumbs={[{ label: 'Teams' }]}
        actions={
          canCreate ? (
            <Link href="/admin/edit-team" className="ps-btn ps-btn-primary teams-list__new">
              <Plus size={14} aria-hidden /> New team
            </Link>
          ) : undefined
        }
      />

      <div className="pug-list__toolbar">
        <SearchInput value={search} onChange={setSearch} placeholder="Search name or slug" aria-label="Search teams" hotkey />
        <div className="ps-tabs" role="group" aria-label="Status">
          {(['active', 'inactive', 'all'] as const).map((s) => (
            <button key={s} type="button" className={`ps-tab${status === s ? ' ps-tab-active' : ''}`} onClick={() => setStatus(s)} aria-pressed={status === s}>
              {s === 'all' ? 'All' : s === 'active' ? 'Active' : 'Inactive'}
            </button>
          ))}
        </div>
        <select className="ps-select" value={region} onChange={(e) => setRegion(e.target.value)} aria-label="Region">
          <option value="all">All regions</option>
          {REGIONS.map((r) => (
            <option key={r} value={r}>{r}</option>
          ))}
        </select>

      </div>

      {error ? (
        <ErrorState message={error} onRetry={() => void load()} />
      ) : (
        <PagedAdminTable
          aria-label="Teams"
          columns={columns}
          rows={visible}
          pageSize={PAGE_SIZE}
          rowKey={(t) => t.id}
          loading={loading}
          sort={{ key: sortKey, direction: sortDir as SortDirection }}
          onSort={onSort}
          rowHref={(t) => `/admin/edit-team?id=${t.id}`}
          emptyTitle={teams.length === 0 ? 'No teams yet' : 'No teams match these filters'}
          emptyHint={teams.length === 0 && canCreate ? 'Create the first team to start building rosters.' : undefined}
        />
      )}
    </AdminPage>
  )
}
