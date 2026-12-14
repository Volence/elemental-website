import { productionMatchFilter } from '@/utilities/productionEligibility'
import { scheduleDayStart } from '@/utilities/productionSchedulePost'
import { matchRegionOptions, matchLeagueOptions } from '@/utilities/matchSearch'
import { withOrgPrefix, cleanMatchTitle } from '@/utilities/teamName'
import type { CollectionConfig } from 'payload'
import { APIError } from 'payload'

import { anyone, department, staffManagerOrAbove } from '@/access'
import { computeCoverageStatus, producerDirectorOverlap } from '@/utilities/productionCoverage'
import { createAuditLogHook, createAuditLogDeleteHook } from '../../utilities/auditLogger'

export const Matches: CollectionConfig = {
  slug: 'matches',
  labels: {
    singular: ({ data }: any) => {
      // Use the title field if available, otherwise show "Match"
      return data?.title || 'Match'
    },
    plural: 'Matches',
  },
  access: {
    // Admins and staff managers create and delete matches. Production leads (e.g. a Lead Caster)
    // also update them: the dashboard shows them the Weekly, Assignment and Schedule Builder tabs,
    // and every change there is a match update - without this their ticks failed silently.
    // Regular production staff sign up through the Production Dashboard only.
    create: staffManagerOrAbove,
    delete: staffManagerOrAbove,
    read: anyone, // Public can read (for frontend)
    update: department('production', 'lead'),
  },
  admin: {
    useAsTitle: 'title',
    defaultColumns: ['titleCell', 'date', 'team', 'status', 'updatedAt'],
    description: 'Manage competitive matches for Elemental teams. Include match details, scores, streams, and VODs.',
    group: 'Data',
    components: {
      views: {
        list: {
          Component: '@/components/MatchesCustomList#default',
        },
      },
    },
    listSearchableFields: ['title', 'opponent', 'team', 'region', 'league', 'season', 'status'],
    pagination: {
      defaultLimit: 10,
    },
  },
  hooks: {
    // Only the production lists opt in. Ordinary match lookups, including
    // FACEIT sync and historical records, must still find the original game.
    beforeOperation: [
      ({ operation, args, req }) => {
        if (operation !== 'read' || 'id' in args || req.query?.productionOnly !== 'true') return
        args.where = { and: [args.where ?? {}, productionMatchFilter(scheduleDayStart())] }
      },
    ],
    afterChange: [
      createAuditLogHook('matches'),
      // Keep the posted broadcast schedule current. The service is a no-op
      // until a post exists for the week, and debounces bursts of saves.
      async ({ doc, previousDoc, operation }) => {
        if (operation !== 'update' && operation !== 'create') return doc
        try {
          const { schedulePostRelevantChange } = await import('@/utilities/productionSchedulePost')
          if (!schedulePostRelevantChange(doc as any, previousDoc as any)) return doc
          const { scheduleProductionScheduleRefresh } = await import('@/discord/services/productionSchedulePost')
          scheduleProductionScheduleRefresh(`match ${doc.id} ${operation}`)
          // The #calendar post lists the same broadcasts.
          const { scheduleCalendarChannelRefresh } = await import('@/discord/commands/calendar')
          scheduleCalendarChannelRefresh()
        } catch (err) {
          console.error('[Matches afterChange] schedule post refresh failed:', err)
        }
        return doc
      },
    ],
    afterDelete: [
      createAuditLogDeleteHook('matches'),
      async ({ doc }) => {
        if (!(doc as any)?.productionWorkflow?.includeInSchedule) return doc
        try {
          const { scheduleProductionScheduleRefresh } = await import('@/discord/services/productionSchedulePost')
          scheduleProductionScheduleRefresh(`match ${doc.id} deleted`)
        } catch (err) {
          console.error('[Matches afterDelete] schedule post refresh failed:', err)
        }
        return doc
      },
    ],
    beforeChange: [
      async ({ data, originalDoc }) => {
        if (data?.syncedFromFaceit || originalDoc?.syncedFromFaceit) return data
        // Auto-mark matches as complete if they're 2+ hours past their scheduled time
        if (data && data.date && data.status === 'scheduled') {
          const matchDate = new Date(data.date)
          const now = new Date()
          const twoHoursAgo = new Date(now.getTime() - 2 * 60 * 60 * 1000)
          
          if (matchDate < twoHoursAgo) {
            data.status = 'complete'
          }
        }
        return data
      },
    ],
    beforeValidate: [
      async ({ data, operation, req, originalDoc }) => {
        // Guard against undefined data
        if (!data) return data
        
        // ─── Sync opponent ↔ team2External fields ───
        // These two fields must stay in sync to prevent stale data showing up
        // in Discord commands, social media, etc.
        if (operation === 'update' && originalDoc) {
          const incomingOpponent = data.opponent
          const incomingExternal = (data as any).team2External
          const prevOpponent = originalDoc.opponent
          const prevExternal = (originalDoc as any).team2External
          
          // Detect which field changed and sync the other
          const opponentChanged = incomingOpponent !== undefined && incomingOpponent !== prevOpponent
          const externalChanged = incomingExternal !== undefined && incomingExternal !== prevExternal
          
          if (data.team2Type === 'internal' && data.team2Internal) {
            data.team2External = null
          } else if (opponentChanged && !externalChanged) {
            // opponent field was edited → sync to team2External
            ;(data as any).team2External = incomingOpponent
            if (!(data as any).team2Type) (data as any).team2Type = 'external'
          } else if (externalChanged && !opponentChanged) {
            // team2External was edited → sync to opponent
            data.opponent = incomingExternal
          } else if (opponentChanged && externalChanged) {
            // Both changed (e.g. bulk update) - team2External takes priority
            data.opponent = incomingExternal
          }
          
          // If opponent name changed, force title regeneration
          if (opponentChanged || externalChanged) {
            const currentTitle = data.title || originalDoc.title || ''
            if (typeof currentTitle === 'string' && currentTitle.includes(' vs ') && prevExternal) {
              // Only regenerate if the old opponent name is in the title
              if (currentTitle.includes(prevExternal) || currentTitle.includes(prevOpponent || '')) {
                data.title = '' // Clear to trigger regeneration below
              }
            }
          }
          
          // Sync FACEIT lobby URL if faceitMatchId exists and lobby is stale/missing
          if ((opponentChanged || externalChanged) && originalDoc.faceitMatchId && !data.faceitLobby) {
            data.faceitLobby = `https://www.faceit.com/en/ow2/room/${originalDoc.faceitMatchId}`
          }
        } else if (operation === 'create') {
          // On create, ensure both fields match
          const opponent = data.opponent
          const external = (data as any).team2External
          if (opponent && !external && (data as any).team2Type === 'external') {
            ;(data as any).team2External = opponent
          } else if (external && !opponent) {
            data.opponent = external
          }
        }
        
        // Partial writes (including the schedule checkbox) must not reset a saved title to Match TBD.
        if (operation === 'update' && data.title === undefined && originalDoc?.title) return data

        // Auto-generate title if:
        // 1. Title is empty/not provided
        // 2. Title contains 'TBD' (indicating placeholder that should be updated)
        const titleIsEmpty = !data.title || (typeof data.title === 'string' && data.title.trim() === '')
        const titleHasTBD = typeof data.title === 'string' && data.title.includes('TBD')
        const shouldRegenerateTitle = titleIsEmpty || titleHasTBD
        
        // Helper to get team name from new flexible fields OR legacy fields
        const getTeamName = async (typeField: string, internalField: string, externalField: string, legacyField?: string) => {
          const type = (data as any)[typeField]
          const internalId = (data as any)[internalField]
          const externalName = (data as any)[externalField]
          
          // New flexible fields take priority
          if (type === 'internal' && internalId) {
            if (typeof internalId === 'number') {
              const team = await req.payload.findByID({ collection: 'teams', id: internalId, depth: 0 })
              return team?.name ? withOrgPrefix(team.name) : 'ELMT'
            } else if (typeof internalId === 'object' && internalId !== null) {
              return internalId.name ? withOrgPrefix(internalId.name) : 'ELMT'
            }
          } else if (type === 'external' && externalName) {
            return externalName
          }
          
          // Fallback to legacy field if new fields not set
          if (legacyField && (data as any)[legacyField]) {
            const legacyValue = (data as any)[legacyField]
            if (typeof legacyValue === 'number') {
              const team = await req.payload.findByID({ collection: 'teams', id: legacyValue, depth: 0 })
              return team?.name ? withOrgPrefix(team.name) : 'ELMT'
            } else if (typeof legacyValue === 'object' && legacyValue !== null) {
              return legacyValue.name ? withOrgPrefix(legacyValue.name) : 'ELMT'
            } else if (typeof legacyValue === 'string') {
              return legacyValue
            }
          }
          return null
        }

        if (shouldRegenerateTitle) {
          try {
            const team1Name = await getTeamName('team1Type', 'team1Internal', 'team1External', 'team')
            const team2Name = await getTeamName('team2Type', 'team2Internal', 'team2External', 'opponent')
            
            // Generate title based on what's available
            if (team1Name && team2Name) {
              data.title = `${team1Name} vs ${team2Name}`
            } else if (team1Name) {
              data.title = `${team1Name} vs TBD`
            } else if (team2Name) {
              data.title = `TBD vs ${team2Name}`
            } else {
              data.title = 'Match TBD'
            }
          } catch (error) {
            console.error('Error auto-generating match title:', error)
            data.title = 'Match'
          }
        } else if (typeof data.title === 'string' && data.title.includes(' vs ')) {
          // Fix existing titles missing "ELMT" prefix for internal teams
          try {
            // Get the raw internal team name (without ELMT prefix) for team 1
            const team1Type = (data as any).team1Type
            const team1InternalId = (data as any).team1Internal
            let team1RawName: string | null = null
            
            if (team1Type === 'internal' && team1InternalId) {
              if (typeof team1InternalId === 'number') {
                const team = await req.payload.findByID({ collection: 'teams', id: team1InternalId, depth: 0 })
                team1RawName = team?.name || null
              } else if (typeof team1InternalId === 'object' && team1InternalId !== null) {
                team1RawName = team1InternalId.name || null
              }
            } else if (!team1Type) {
              // Legacy: check the 'team' field
              const legacyTeam = (data as any).team
              if (typeof legacyTeam === 'number') {
                const team = await req.payload.findByID({ collection: 'teams', id: legacyTeam, depth: 0 })
                team1RawName = team?.name || null
              } else if (typeof legacyTeam === 'object' && legacyTeam !== null) {
                team1RawName = legacyTeam.name || null
              }
            }
            
            if (team1RawName) {
              const title = data.title
              // Check if title starts with the raw team name without ELMT prefix
              if (title.startsWith(team1RawName + ' vs') && !title.startsWith('ELMT ')) {
                data.title = `ELMT ${title}`
              }
            }
          } catch (error) {
            // Don't fail the save if prefix fix errors
            console.error('Error fixing ELMT prefix:', error)
          }
        }
        
        return data
      },
      async ({ data, originalDoc }) => {
        // Coverage and the producer/director rule live in utilities/productionCoverage so the
        // dashboard and the tests read the same definition this hook writes.
        if (data && data.productionWorkflow) {
          // A priority-only edit must preserve coverage and existing role constraints.
          const pw = { ...originalDoc?.productionWorkflow, ...data.productionWorkflow }
          const both = producerDirectorOverlap(pw)
          if (both.length > 0) {
            throw new APIError(
              'A person cannot be both Producer and Director on the same match - the two jobs run at the same time.',
              400,
            )
          }
          data.productionWorkflow.coverageStatus = computeCoverageStatus(pw)
        }
        return data
      },
    ],
  },
  fields: [
    {
      name: 'matchActions',
      type: 'ui',
      admin: {
        components: {
          Field: '@/components/MatchActions#default',
        },
      },
    },
    {
      type: 'tabs',
      tabs: [
        {
          label: 'Basic Info',
          description: 'Match details, teams, date, and status',
          fields: [
            {
              name: 'matchType',
              type: 'select',
              required: true,
              defaultValue: 'team-match',
              options: [
                { label: 'Team Match', value: 'team-match' },
                { label: 'Organization Event', value: 'organization-event' },
                { label: 'Show Match', value: 'show-match' },
                { label: 'Content Production', value: 'content-production' },
              ],
              admin: {
                description: 'Match type affects how it appears in Weekly View',
              },
            },
            // --- Team 1 (Your side) ---
            {
              name: 'team1Type',
              type: 'select',
              defaultValue: 'internal',
              options: [
                { label: 'ELMT Team', value: 'internal' },
                { label: 'Other Team', value: 'external' },
              ],
              admin: {
                description: 'Is Team 1 an ELMT team or external?',
              },
            },
            {
              name: 'team1Internal',
              type: 'relationship',
              relationTo: 'teams',
              required: false,
              admin: {
                description: 'Select ELMT team',
                condition: (data) => data.team1Type === 'internal',
              },
            },
            {
              name: 'team1External',
              type: 'text',
              required: false,
              admin: {
                description: 'Enter external team name',
                condition: (data) => data.team1Type === 'external',
              },
            },
            // --- Team 2 (Opponent side) ---
            {
              name: 'team2Type',
              type: 'select',
              defaultValue: 'external',
              options: [
                { label: 'ELMT Team', value: 'internal' },
                { label: 'Other Team', value: 'external' },
              ],
              admin: {
                description: 'Is Team 2 an ELMT team or external?',
              },
            },
            {
              name: 'team2Internal',
              type: 'relationship',
              relationTo: 'teams',
              required: false,
              admin: {
                description: 'Select ELMT team',
                condition: (data) => data.team2Type === 'internal',
              },
            },
            {
              name: 'team2External',
              type: 'text',
              required: false,
              admin: {
                description: 'Enter external team name',
                condition: (data) => data.team2Type === 'external',
              },
            },
            // --- Legacy fields (kept for backwards compatibility) ---
            {
              name: 'team',
              type: 'relationship',
              relationTo: 'teams',
              required: false,
              admin: {
                description: 'LEGACY: Use Team 1 fields above instead. Kept for backwards compatibility.',
                condition: () => false, // Hide from UI, only used by existing data/API
              },
            },
            {
              name: 'opponent',
              type: 'text',
              required: false,
              admin: {
                description: 'LEGACY: Use Team 2 fields above instead. Kept for backwards compatibility.',
                condition: () => false, // Hide from UI, only used by existing data/API
              },
            },
            {
              name: 'date',
              type: 'date',
              required: true,
              admin: {
                date: {
                  pickerAppearance: 'dayAndTime',
                },
                description: 'Match date and time',
              },
            },
            {
              type: 'row',
              fields: [
                {
                  name: 'region',
                  type: 'select',
                  required: true,
                  options: matchRegionOptions,
                },
                {
                  name: 'league',
                  type: 'select',
                  required: true,
                  options: matchLeagueOptions,
                },
              ],
            },
            {
              type: 'row',
              fields: [
                {
                  name: 'season',
                  type: 'text',
                  admin: {
                    description: 'Season identifier (e.g., "S7 Regular Season")',
                  },
                },
                {
                  name: 'status',
                  type: 'select',
                  required: true,
                  defaultValue: 'scheduled',
                  options: [
                    { label: 'Scheduled', value: 'scheduled' },
                    { label: 'Complete', value: 'complete' },
                    { label: 'Cancelled', value: 'cancelled' },
                  ],
                  admin: {
                    description: 'FACEIT reports the match status. Other scheduled matches are marked complete when saved over two hours after their start.',
                  },
                },
              ],
            },
            {
              name: 'title',
              type: 'text',
              hooks: {
                afterRead: [({ value }) => typeof value === 'string' ? cleanMatchTitle(value) : value],
                beforeChange: [({ value }) => typeof value === 'string' ? cleanMatchTitle(value) : value],
              },
              required: false,
              admin: {
                description: 'Match title (auto-generated from team + opponent if left blank). You can override the auto-generated title by entering a custom one here.',
                placeholder: 'Leave blank to auto-generate (e.g., "ELMT Dragon vs Opponent Team")',
              },
            },
            {
              name: 'titleCell',
              type: 'text',
              admin: {
                hidden: true,
                components: {
                  Cell: '@/components/MatchesListColumns/TitleCell#default',
                },
              },
            },
          ],
        },
        {
          label: 'Score',
          description: 'Match scores and results',
          fields: [
            {
              name: 'score',
              type: 'group',
              admin: {
                style: {
                  borderWidth: 0,
                  padding: 0,
                  margin: 0,
                },
              },
              fields: [
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'elmtScore',
                      label: 'ELMT Score',
                      type: 'number',
                      admin: {
                        description: 'ELMT team score',
                      },
                    },
                    {
                      name: 'opponentScore',
                      label: 'Opponent Score',
                      type: 'number',
                      admin: {
                        description: 'Opponent team score',
                      },
                    },
                  ],
                },
              ],
            },
          ],
        },
        {
          label: 'Stream & Links',
          description: 'Stream information and external links',
          fields: [
            {
              name: 'broadcastAiredAt',
              type: 'date',
              admin: { readOnly: true, description: 'Broadcast time confirmed in Production.' },
              hooks: {
                beforeChange: [({ value, originalDoc, siblingData }) => {
                  if (!value || value === originalDoc?.broadcastAiredAt) return value
                  const date = siblingData.date ?? originalDoc?.date
                  const status = siblingData.status ?? originalDoc?.status
                  if (status === 'cancelled' || Date.parse(date) > Date.now() || Date.parse(value) !== Date.parse(date)) {
                    throw new APIError('Only confirm an aired broadcast at its scheduled time or later.', 400)
                  }
                  return value
                }],
              },
            },
            {
              name: 'stream',
              type: 'group',
              fields: [
                {
                  name: 'url',
                  type: 'text',
                  admin: {
                    description: 'Twitch stream URL',
                  },
                },
                {
                  name: 'streamedBy',
                  type: 'text',
                  admin: {
                    description: 'Who is streaming (e.g., "twitch.tv/elmt_gg" or "twitch.tv/bullskunk")',
                  },
                },
              ],
            },
            {
              name: 'faceitLobby',
              type: 'text',
              admin: {
                description: 'FACEIT lobby URL (auto-populated if synced from FaceIt)',
              },
            },
            {
              name: 'faceitRoomId',
              type: 'text',
              admin: {
                description: 'FaceIt Room ID (for generating room links) - auto-populated by sync',
                readOnly: true,
              },
            },
            {
              name: 'faceitMatchId',
              type: 'text',
              admin: {
                description: 'FaceIt Match ID - auto-populated by sync',
                readOnly: true,
              },
            },
            {
              name: 'vod',
              type: 'text',
              admin: {
                description: 'VOD/replay URL (YouTube or Twitch)',
              },
            },
          ],
        },
        {
          label: 'Production Workflow',
          description: 'Staff availability, assignments, and broadcast schedule (used in Production Dashboard)',
          fields: [
            {
              name: 'productionWorkflow',
              type: 'group',
              fields: [
                {
                  name: 'priority',
                  type: 'select',
                  defaultValue: 'none',
                  options: [
                    { label: 'None', value: 'none' },
                    { label: 'Low', value: 'low' },
                    { label: 'Medium', value: 'medium' },
                    { label: 'High', value: 'high' },
                    { label: 'Urgent', value: 'urgent' },
                  ],
                },
                {
                  name: 'weekGenerated',
                  type: 'date',
                  admin: {
                    readOnly: true,
                    description: 'When this match was auto-generated',
                  },
                },
                {
                  name: 'isArchived',
                  type: 'checkbox',
                  defaultValue: false,
                  admin: {
                    description: 'Archived matches hidden from Weekly View',
                  },
                },
                // SIGNUPS: Staff who are AVAILABLE and want to work this match
                {
                  name: 'observerSignups',
                  type: 'relationship',
                  relationTo: 'people',
                  hasMany: true,
                  label: '✋ Observer Signups',
                  admin: { 
                    description: 'Staff who are AVAILABLE to observe (not yet confirmed)'
                  },
                },
                {
                  name: 'producerSignups',
                  type: 'relationship',
                  relationTo: 'people',
                  hasMany: true,
                  label: '✋ Producer Signups',
                  admin: { 
                    description: 'Staff who are AVAILABLE to produce (not yet confirmed)'
                  },
                },
                {
                  name: 'casterSignups',
                  type: 'array',
                  dbName: 'caster_su',
                  minRows: 0,
                  label: '✋ Caster Signups',
                  admin: {
                    description: 'Staff who are AVAILABLE to cast (not yet confirmed)'
                  },
                  fields: [
                    {
                      name: 'user',
                      type: 'relationship',
                      relationTo: 'people',
                      required: true,
                    },
                    {
                      name: 'style',
                      type: 'select',
                      label: 'Casting Style',
                      options: [
                        { label: 'Play-by-Play', value: 'play-by-play' },
                        { label: 'Color', value: 'color' },
                        { label: 'Both', value: 'both' },
                      ],
                    },
                  ],
                },
                // ASSIGNMENTS: Staff who are CONFIRMED to work this match
                {
                  name: 'assignedObservers',
                  type: 'relationship',
                  relationTo: 'people',
                  hasMany: true,
                  label: '✅ Assigned Observers',
                  admin: {
                    description: 'CONFIRMED observers who WILL work this match (in game)'
                  },
                },
                {
                  name: 'assignedProducers',
                  type: 'relationship',
                  relationTo: 'people',
                  hasMany: true,
                  label: '✅ Assigned Producers',
                  admin: {
                    description: 'CONFIRMED producers who WILL work this match'
                  },
                },
                {
                  name: 'assignedDirectors',
                  type: 'relationship',
                  relationTo: 'people',
                  hasMany: true,
                  label: '✅ Assigned Directors',
                  admin: {
                    description: 'CONFIRMED directors, who call which observer view goes out. Optional, and drawn from the producer signups - nobody may produce and direct the same match.'
                  },
                },
                {
                  name: 'assignedCasters',
                  type: 'array',
                  minRows: 0,
                  dbName: 'assigned_c',
                  label: '✅ Assigned Casters',
                  admin: {
                    description: 'CONFIRMED casters who WILL work this match (2 for full coverage)'
                  },
                  fields: [
                    {
                      name: 'user',
                      type: 'relationship',
                      relationTo: 'people',
                      required: true,
                    },
                    {
                      name: 'style',
                      type: 'select',
                      label: 'Casting Style',
                      options: [
                        { label: 'Play-by-Play', value: 'play-by-play' },
                        { label: 'Color', value: 'color' },
                        { label: 'Both', value: 'both' },
                      ],
                    },
                  ],
                },
                {
                  name: 'placeholderStaff',
                  type: 'array',
                  minRows: 0,
                  dbName: 'placeholder_staff',
                  label: '✅ Placeholder Staff (name only)',
                  admin: {
                    description: 'Someone working this match who could not sign up. Shown by name in the schedule post, never tagged, and counted toward coverage.',
                  },
                  fields: [
                    {
                      name: 'role',
                      type: 'select',
                      required: true,
                      options: [
                        { label: 'Caster', value: 'caster' },
                        { label: 'Observer', value: 'observer' },
                        { label: 'Producer', value: 'producer' },
                        { label: 'Director', value: 'director' },
                      ],
                    },
                    {
                      name: 'name',
                      type: 'text',
                      required: true,
                    },
                  ],
                },
                {
                  name: 'coverageStatus',
                  type: 'select',
                  admin: {
                    readOnly: true,
                    description: 'Auto-calculated: none/partial/full',
                  },
                  options: [
                    { label: 'No Coverage', value: 'none' },
                    { label: 'Partial Coverage', value: 'partial' },
                    { label: 'Full Coverage', value: 'full' },
                  ],
                },
                {
                  name: 'includeInSchedule',
                  type: 'checkbox',
                  defaultValue: false,
                  admin: {
                    description: 'Include in Schedule Generator export',
                  },
                },
                {
                  name: 'dateChanged',
                  type: 'checkbox',
                  defaultValue: false,
                  admin: {
                    description: 'Set automatically when FACEIT sync detects a date change. Signups are cleared when this happens.',
                    readOnly: true,
                  },
                },
                {
                  name: 'previousDate',
                  type: 'date',
                  admin: {
                    readOnly: true,
                    description: 'The original date before the match was rescheduled',
                    date: {
                      pickerAppearance: 'dayAndTime',
                    },
                  },
                },
                {
                  name: 'productionNotes',
                  type: 'richText',
                  admin: {
                    description: 'Internal production notes',
                  },
                },
              ],
            },
          ],
        },
      ],
    },
    // Tournament slot flag (for bulk-created pre-match signups)
    {
      name: 'isTournamentSlot',
      type: 'checkbox',
      defaultValue: false,
      admin: {
        position: 'sidebar',
        description: 'Tournament slot for pre-match signups (not a confirmed match yet)',
      },
    },
    // FaceIt Integration (sidebar)
    {
      name: 'isPlayoff',
      type: 'checkbox',
      defaultValue: false,
      admin: {
        position: 'sidebar',
        description: 'Playoff match (auto-set by sync)',
        readOnly: true,
      },
    },
    {
      name: 'syncedFromFaceit',
      type: 'checkbox',
      defaultValue: false,
      admin: {
        position: 'sidebar',
        description: 'Auto-populated from FaceIt API',
        readOnly: true,
      },
    },
    {
      name: 'faceitSeasonId',
      type: 'relationship',
      relationTo: 'faceit-seasons',
      hasMany: false,
      admin: {
        position: 'sidebar',
        description: 'Link to FaceIt season data',
        readOnly: true,
      },
    },
    // Keep slug in sidebar
    {
      name: 'slug',
      type: 'text',
      admin: {
        position: 'sidebar',
        readOnly: true,
      },
      hooks: {
        beforeValidate: [
          ({ value, data }) => {
            // Auto-generate slug if not provided
            if (!value) {
              return `match-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`
            }
            return value
          },
        ],
      },
    },
  ],
  // Note: hooks are defined above in the main config (beforeValidate for title generation)
  // Activity log hooks temporarily disabled:
  // hooks: {
  //   afterChange: [createActivityLogHook('matches')],
  //   afterDelete: [createActivityLogDeleteHook('matches')],
  // },
}

