import { selectFaceitSeason } from '@/utilities/activeFaceitSeason'
import { relId } from '@/utilities/productionCoverage'
import { checkTeamEdit, lockTeamEdit } from './hooks/editor'
import { SCHEDULE_TIMEZONES } from '@/utilities/scheduleTimezones'
import { revalidateTeamsAfterChange, revalidateTeamsAfterDelete } from './hooks/revalidateTeams'
import type { CollectionConfig } from 'payload'

import { anyone, withAccess, staffManagerOrAbove, teamManager, hideUnless } from '@/access'
import { createAuditLogHook, createAuditLogDeleteHook } from '../../utilities/auditLogger'
import { invalidateTeamsCache } from '@/access/teamsCache'

const formatSlug = (value: string): string => {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
}

export const Teams: CollectionConfig = {
  slug: 'teams',
  labels: {
    singular: 'Team',
    plural: 'Teams',
  },
  access: {
    // Admins, staff managers, and anyone with team access (manager/coach/captain/region-lead/
    // access-only) can create teams.
    create: withAccess((a) => a.canManagePeople || a.teamIds.size > 0),
    // Admins and staff managers can delete teams
    delete: staffManagerOrAbove,
    // Anyone can read teams (public)
    read: anyone,
    // Admins and staff managers can update all teams; team-access people can only update
    // the teams they have access to. The document id is the team id.
    update: teamManager(),
  },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'region', 'rating', 'active'],
    description: 'Manage all Elemental teams, including rosters, staff, and achievements.',
    group: 'Organization',
    // Anyone with team access reaches their team through /admin/teams (TeamsList) and
    // /admin/edit-team; the nav entry is built from this gate, so it has to admit them too.
    hidden: hideUnless((a) => a.canManagePeople || a.teamIds.size > 0),
    components: {
      // The list lives at /admin/teams (src/components/TeamsList); this sends the stock list there.
      beforeList: ['@/components/TeamsList/ListRedirect#default'],
    },
  },
  fields: [
    {
      name: 'viewOnSite',
      type: 'ui',
      admin: {
        components: {
          Field: {
            path: '@/components/ViewOnSiteButton',
            clientProps: {
              basePath: '/teams',
            },
          },
        },
      },
    },
    {
      type: 'tabs',
      tabs: [
        {
          label: 'Basic Info',
          fields: [
            {
              name: 'name',
              type: 'text',
              required: true,
              admin: {
                description: 'Team display name (e.g., "Garden", "Dragon", "Fire")',
              },
            },
            {
              name: 'logo',
              type: 'relationship',
              relationTo: 'graphics-assets',
              hasMany: false,
              filterOptions: {
                mimeType: { contains: 'image' },
              },
              admin: {
                description: 'Select the team logo image from the Files library',
                allowCreate: true,
              },
            },
            // Cached filename for fast list view display (auto-populated on save)
            {
              name: 'logoFilename',
              type: 'text',
              admin: {
                hidden: true, // Hidden from UI, auto-managed
              },
            },
            {
              name: 'region',
              type: 'select',
              admin: {
                description: 'Geographic region where the team competes',
              },
              options: [
                { label: 'North America', value: 'NA' },
                { label: 'EMEA', value: 'EMEA' },
                { label: 'South America', value: 'SA' },
                { label: 'Oceania', value: 'OCE' },
                { label: 'Southeast Asia', value: 'SEA' },
                { label: 'Asia-Pacific', value: 'APAC' },
                { label: 'China', value: 'China' },
                { label: 'Other', value: 'Other' },
              ],
              validate: (value: string | null | undefined) => {
                if (value === 'EU') {
                  return 'Please change "EU" to "EMEA" - Europe region has been renamed to EMEA (Europe, Middle East, and Africa)'
                }
                return true
              },
            },
            {
              name: 'rating',
              type: 'text',
              admin: {
                description: 'Team skill rating or tier (e.g., "FACEIT Masters", "FACEIT Expert", "FACEIT Advanced", "FACEIT Intermediate", "FACEIT Open", "4.5K", "3.5K")',
              },
            },
            {
              name: 'brandingPrimary',
              type: 'text',
              admin: {
                description: 'Primary branding color (bright neon outline/glow). Used in the Clean Glow logo system.',
                components: {
                  Field: {
                    path: '@/collections/Teams/BrandingColorField#default',
                    clientProps: {
                      path: 'brandingPrimary',
                      label: 'Branding Primary (Glow)',
                      description: 'Bright neon color for outlines and glow effects',
                    },
                  },
                },
              },
            },
            {
              name: 'brandingSecondary',
              type: 'text',
              admin: {
                description: 'Secondary branding color (bright neon outline/glow). Used in the Clean Glow logo system.',
                components: {
                  Field: {
                    path: '@/collections/Teams/BrandingColorField#default',
                    clientProps: {
                      path: 'brandingSecondary',
                      label: 'Branding Secondary (Fill)',
                      description: 'Second neon color for fills and secondary elements',
                    },
                  },
                },
              },
            },
            {
              name: 'bio',
              type: 'textarea',
              admin: {
                description: 'Optional team bio or description to display on the team page. Great for team history, philosophy, or fun facts!',
              },
            },
            {
              name: 'active',
              type: 'checkbox',
              defaultValue: true,
              admin: {
                description: 'Whether this team is currently active and competing',
              },
            },
            {
              name: 'achievements',
              type: 'array',
              admin: {
                description: 'Notable achievements and accomplishments for this team',
              },
              fields: [
                {
                  name: 'achievement',
                  type: 'text',
                  required: true,
                  admin: {
                    description: 'Achievement text (e.g., "Faceit S5 Advanced Champions")',
                  },
                },
              ],
            },
          ],
        },
        {
          label: 'Staff',
          fields: [
            {
              name: 'staffCountIndicator',
              type: 'ui',
              admin: {
                components: {
                  Field: '@/components/TeamTabCounts/StaffCount',
                },
              },
            },
            {
              name: 'manager',
              type: 'array',
              admin: {
                description: 'Team managers. Use the Person field to link to the People collection (recommended). Tip: A person can be both manager and coach - they will appear once with both roles on their player page. Click "Create Person" to add someone new without leaving this page.',
              },
              fields: [
                {
                  name: 'person',
                  type: 'relationship',
                  relationTo: 'people',
                  required: true,
                  hasMany: false,
                  filterOptions: () => {
                    // Return empty object to allow all people, but enable server-side filtering
                    return {}
                  },
                  admin: {
                    description: 'Link to a person in the People collection. Social links are managed in the People collection.',
                    allowCreate: true,
                  },
                },
              ],
            },
            {
              name: 'coaches',
              type: 'array',
              admin: {
                description: 'Team coaches. Use the Person field to link to the People collection (recommended). Tip: A person can be both manager and coach - they will appear once with both roles on their player page. Click "Create Person" to add someone new without leaving this page.',
              },
              fields: [
                {
                  name: 'person',
                  type: 'relationship',
                  relationTo: 'people',
                  required: true,
                  hasMany: false,
                  filterOptions: () => {
                    // Return empty object to allow all people, but enable server-side filtering
                    return {}
                  },
                  admin: {
                    description: 'Link to a person in the People collection. Social links are managed in the People collection.',
                    allowCreate: true,
                  },
                },
              ],
            },
            {
              name: 'captain',
              type: 'array',
              admin: {
                description: 'Team captains. Use the Person field to link to the People collection (recommended). Tip: A player can be both captain and on the roster - they will appear once with both roles. Click "Create Person" to add someone new without leaving this page.',
              },
              fields: [
                {
                  name: 'person',
                  type: 'relationship',
                  relationTo: 'people',
                  required: true,
                  hasMany: false,
                  filterOptions: () => {
                    // Return empty object to allow all people, but enable server-side filtering
                    return {}
                  },
                  admin: {
                    description: 'Link to a person in the People collection. Social links are managed in the People collection.',
                    allowCreate: true,
                  },
                },
              ],
            },
            {
              name: 'coCaptain',
              type: 'relationship',
              relationTo: 'people',
              admin: {
                description: 'Co-captain (link to People collection).',
                allowCreate: true,
              },
            },
          ],
        },
        {
          label: 'Roster',
          fields: [
            {
              name: 'rosterCountIndicator',
              type: 'ui',
              admin: {
                components: {
                  Field: '@/components/TeamTabCounts/RosterCount',
                },
              },
            },
            {
              name: 'rosterReorder',
              type: 'ui',
              admin: {
                components: {
                  Field: '@/components/RosterField#default',
                },
              },
            },
            {
              name: 'roster',
              type: 'array',
              admin: {
                description: 'Active roster players. Use the Person field to link to the People collection (recommended). Each player must have a role (Tank, DPS, or Support). Tip: Click "Create Person" to add someone new without leaving this page.',
                isSortable: false,
              },
              fields: [
                {
                  name: 'person',
                  type: 'relationship',
                  relationTo: 'people',
                  required: true,
                  hasMany: false,
                  filterOptions: () => {
                    // Return empty object to allow all people, but enable server-side filtering
                    return {}
                  },
                  admin: {
                    description: 'Link to a person in the People collection. Social links are managed in the People collection.',
                    allowCreate: true,
                  },
                },
                {
                  name: 'role',
                  type: 'select',
                  required: true,
                  admin: {
                    description: 'Player role in-game',
                  },
                  options: [
                    { label: 'Tank', value: 'tank' },
                    { label: 'DPS', value: 'dps' },
                    { label: 'Support', value: 'support' },
                  ],
                },
                {
                  name: 'lastScheduleRole',
                  type: 'text',
                  admin: {
                    description: 'Most recent schedule role this player was assigned, auto-filled by the scheduler to carry forward week-to-week. Not normally edited by hand.',
                    readOnly: true,
                  },
                },
              ],
            },
            {
              name: 'subs',
              type: 'array',
              admin: {
                description: 'Substitute players who can fill in when needed. Use the Person field to link to the People collection (recommended), or use Name field for backward compatibility.',
              },
              fields: [
                {
                  name: 'person',
                  type: 'relationship',
                  relationTo: 'people',
                  required: true,
                  hasMany: false,
                  filterOptions: () => {
                    // Return empty object to allow all people, but enable server-side filtering
                    return {}
                  },
                  admin: {
                    description: 'Link to a person in the People collection. Social links are managed in the People collection.',
                    allowCreate: true,
                  },
                },
                {
                  name: 'lastScheduleRole',
                  type: 'text',
                  admin: {
                    description: 'Most recent schedule role this player was assigned, auto-filled by the scheduler to carry forward week-to-week. Not normally edited by hand.',
                    readOnly: true,
                  },
                },
              ],
            },
          ],
        },
        {
          label: 'FaceIt Integration',
          fields: [
            {
              name: 'faceitEnabled',
              type: 'checkbox',
              defaultValue: false,
              admin: {
                description: 'Enable FaceIt competitive tracking for this team',
              },
            },
            {
              name: 'faceitTeamId',
              type: 'text',
              admin: {
                description: 'FaceIt Team ID (e.g., bc03efbc-725a-42f2-8acb-c8ee9783c8ae) - Find this on the team\'s FaceIt profile URL',
                condition: (data) => data.faceitEnabled === true,
              },
            },
            {
              name: 'faceitTeamUrlHelper',
              type: 'ui',
              admin: {
                components: {
                  Field: '@/components/FaceitUrlHelper#TeamUrlHelper',
                },
                condition: (data) => data.faceitEnabled === true,
              },
            },
            {
              name: 'currentFaceitLeague',
              type: 'relationship',
              relationTo: 'faceit-leagues',
              hasMany: false,
              admin: {
                description: 'Current league/season this team is competing in - Selecting this auto-creates the season entry',
                condition: (data) => data.faceitEnabled === true,
              },
            },
            {
              name: 'faceitWithdrawn',
              type: 'checkbox',
              defaultValue: false,
              label: 'Withdrawn from current season',
              admin: {
                description:
                  'Team dropped out mid-season. Stops match sync and Discord posts but keeps history visible. Cleared automatically at the next rollover.',
                condition: (data) => data.faceitEnabled === true,
              },
            },
            {
              name: 'faceitShowCompetitiveSection',
              type: 'checkbox',
              defaultValue: true,
              admin: {
                description: 'Display FaceIt competitive data on team page frontend',
                condition: (data) => data.faceitEnabled === true,
              },
            },
            {
              name: 'currentFaceitSeason',
              type: 'relationship',
              relationTo: 'faceit-seasons',
              hasMany: false,
              admin: {
                description: 'Current active season data (auto-populated)',
                readOnly: true,
                hidden: true, // Hidden from UI, only used internally for data linking
              },
            },
            {
              name: 'faceitSyncButton',
              type: 'ui',
              admin: {
                components: {
                  Field: '@/components/FaceitSyncButton',
                },
                condition: (data) => data.faceitEnabled === true,
              },
            },
          ],
        },
        {
          label: 'Scheduling',
          description: 'Configure poll and schedule automation for this team',
          fields: [
            {
              type: 'row',
              fields: [
                {
                  name: 'rolePreset',
                  type: 'select',
                  defaultValue: 'specific',
                  admin: {
                    description: 'Role format for schedules',
                    width: '50%',
                  },
                  options: [
                    { label: 'Specific (Tank, Hitscan, Flex DPS, MS, FS)', value: 'specific' },
                    { label: 'Generic (Tank, DPS, Support)', value: 'generic' },
                    { label: 'Custom', value: 'custom' },
                  ],
                },
                {
                  name: 'customRoles',
                  type: 'text',
                  admin: {
                    description: 'Comma-separated roles (e.g., "Tank, DPS, Support")',
                    width: '50%',
                    condition: (data) => data.rolePreset === 'custom',
                  },
                },
              ],
            },
            {
              name: 'discordThreads',
              type: 'group',
              label: 'Discord Forum Threads',
              admin: {
                description: 'Thread IDs for poll and schedule automation. Right-click a thread → Copy Link → Extract the ID.',
              },
              fields: [
                {
                  name: 'availabilityThreadId',
                  type: 'text',
                  admin: {
                    description: 'Thread where availability polls are posted (auto-links polls to this team)',
                  },
                },
                {
                  name: 'calendarThreadId',
                  type: 'text',
                  admin: {
                    description: 'Thread where weekly schedules are published',
                  },
                },
                {
                  name: 'scheduleThreadId',
                  type: 'text',
                  admin: {
                    description: 'Thread for day-of reminders and scrim details',
                  },
                },
                {
                  name: 'scrimCodesThreadId',
                  type: 'text',
                  admin: {
                    description: 'Thread where scrim codes/results are posted (Phase 2)',
                  },
                },
              ],
            },
            {
              name: 'scheduleTimezone',
              type: 'select',
              admin: {
                description: 'Timezone for availability calendars and schedule display',
              },
              options: SCHEDULE_TIMEZONES,
            },
            {
              name: 'nextWeekReleaseDay',
              type: 'select',
              defaultValue: 'friday',
              admin: {
                description:
                  "Day of the week when next week's availability calendar opens for voting. If the day is missed, it releases on the next visit that week.",
              },
              options: [
                { label: 'Monday (full week ahead)', value: 'monday' },
                { label: 'Tuesday', value: 'tuesday' },
                { label: 'Wednesday', value: 'wednesday' },
                { label: 'Thursday', value: 'thursday' },
                { label: 'Friday (default)', value: 'friday' },
                { label: 'Saturday', value: 'saturday' },
                { label: 'Sunday', value: 'sunday' },
              ],
            },
            {
              name: 'scheduleBlocks',
              type: 'array',
              label: 'Availability Time Blocks',
              admin: {
                description: 'Time blocks for availability calendars. Default: 3 blocks covering 6 PM to midnight in the team\'s timezone.',
              },
              defaultValue: [
                { label: '6-8 PM', startTime: '18:00', endTime: '20:00' },
                { label: '8-10 PM', startTime: '20:00', endTime: '22:00' },
                { label: '10-12 AM', startTime: '22:00', endTime: '00:00' },
              ],
              fields: [
                {
                  type: 'row',
                  fields: [
                    {
                      name: 'label',
                      type: 'text',
                      required: true,
                      admin: {
                        width: '40%',
                        placeholder: 'e.g., 6-8 PM',
                      },
                    },
                    {
                      name: 'startTime',
                      type: 'text',
                      required: true,
                      admin: {
                        width: '30%',
                        placeholder: '18:00',
                        description: '24h format',
                      },
                    },
                    {
                      name: 'endTime',
                      type: 'text',
                      required: true,
                      admin: {
                        width: '30%',
                        placeholder: '20:00',
                        description: '24h format',
                      },
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    },
    {
      name: 'logoPreviewSidebar',
      type: 'ui',
      admin: {
        position: 'sidebar',
        components: {
          Field: '@/components/TeamLogoPreview',
        },
      },
    },
    {
      name: 'slug',
      type: 'text',
      admin: {
        description: 'URL-friendly identifier (auto-generated from name). Admins can edit.',
        position: 'sidebar',
      },
      hooks: {
        beforeValidate: [
          ({ value, data }) => {
            // Auto-generate slug from name if slug is empty
            if (!value && data?.name) {
              return formatSlug(data.name)
            }
            // Format existing slug value
            if (value) {
              return formatSlug(value)
            }
            return value
          },
        ],
      },
    },
    {
      name: 'activeTournaments',
      type: 'relationship',
      relationTo: 'tournament-templates',
      hasMany: true,
      admin: {
        description: 'Tournaments this team is currently participating in (auto-generates weekly matches)',
        position: 'sidebar',
      },
    },
    {
      name: 'competitiveRating',
      type: 'number',
      admin: {
        description: 'Team skill rating (SR) for sorting team cards',
        position: 'sidebar',
      },
    },
    {
      name: 'discordCardMessageId',
      type: 'text',
      admin: {
        description: 'Discord message ID for team card (auto-managed)',
        position: 'sidebar',
        readOnly: true,
      },
    },
    {
      name: 'discordFaceitUpdateMessageId',
      type: 'text',
      admin: {
        description: 'Discord message ID for faceit updates channel (auto-managed)',
        position: 'sidebar',
        readOnly: true,
      },
    },
    // Discord provisioning fields - managed by Discord Server Manager provision endpoint
    {
      name: 'discordTeamRoleId',
      type: 'text',
      admin: {
        description: 'Discord "Team X" role ID (auto-managed by provisioning)',
        position: 'sidebar',
        readOnly: true,
      },
    },
    {
      name: 'discordAccessRoleId',
      type: 'text',
      admin: {
        description: 'Discord "X Access" role ID (auto-managed by provisioning)',
        position: 'sidebar',
        readOnly: true,
      },
    },
    {
      name: 'discordCategoryId',
      type: 'text',
      admin: {
        description: 'Discord channel category ID (auto-managed by provisioning)',
        position: 'sidebar',
        readOnly: true,
      },
    },
    {
      name: 'discordProvisioned',
      type: 'checkbox',
      defaultValue: false,
      admin: {
        description: 'Whether Discord roles and channels have been provisioned',
        position: 'sidebar',
        readOnly: true,
      },
    },
    {
      name: 'discordEmoji',
      type: 'text',
      admin: {
        description: 'Emoji used in category name decoration',
        position: 'sidebar',
      },
    },
  ],
  hooks: {
    beforeOperation: [lockTeamEdit],
    afterChange: [
      createAuditLogHook('teams'),
      revalidateTeamsAfterChange,
      // Withdrawn from the current FACEIT season: pull the team's upcoming synced
      // matches so they leave the production and public schedules.
      async ({ doc, operation, previousDoc, req }) => {
        if (operation !== 'update' || doc.faceitWithdrawn !== true || previousDoc?.faceitWithdrawn === true) return doc
        try {
          const upcoming = await req.payload.find({
            collection: 'matches',
            where: {
              and: [
                { syncedFromFaceit: { equals: true } },
                { status: { equals: 'scheduled' } },
                { date: { greater_than: new Date().toISOString() } },
                { or: [{ team1Internal: { equals: doc.id } }, { team: { equals: doc.id } }] },
              ],
            },
            limit: 100,
            depth: 0,
            overrideAccess: true,
            req,
          })
          for (const match of upcoming.docs) {
            await req.payload.update({ collection: 'matches', id: match.id, data: { status: 'cancelled' }, overrideAccess: true, req })
          }
          if (upcoming.docs.length > 0) {
            console.log(`[Teams] ${doc.name} withdrawn: cancelled ${upcoming.docs.length} upcoming FACEIT matches`)
          }
        } catch (err) {
          console.error('[Teams afterChange] withdraw cancel error:', err)
        }
        return doc
      },
      // Update Discord team card when roster, logo, or rating changes
      async ({ doc, operation, previousDoc, req }) => {
        // Skip if this update is from Discord card system (to prevent loops)
        if (req.context?.skipDiscordUpdate) return

        if (operation === 'update') {
          const fields = ['roster', 'subs', 'manager', 'coaches', 'captain', 'coCaptain', 'logo', 'name', 'slug', 'active',
            'rating', 'region', 'competitiveRating', 'currentFaceitLeague', 'brandingPrimary', 'faceitEnabled', 'faceitTeamId']
          if (!fields.some(key => JSON.stringify(doc[key]) !== JSON.stringify(previousDoc?.[key]))) return
        }

        setImmediate(async () => {
          try {
            const { postOrUpdateTeamCard } = await import('../../discord/services/teamCards')
            await postOrUpdateTeamCard({ teamId: doc.id })
          } catch (error) {
            console.error('Failed to update Discord team card:', error)
          }
        })
      },
      () => { invalidateTeamsCache() },
    ],
    afterDelete: [
      revalidateTeamsAfterDelete,
      createAuditLogDeleteHook('teams'),
      // Remove the deleted team's card without rebuilding the channel.
      async ({ doc }) => {
        if (typeof globalThis !== 'undefined') {
          setImmediate(async () => {
            try {
              const { postOrUpdateTeamCard } = await import('../../discord/services/teamCards')
              await postOrUpdateTeamCard({ teamId: doc.id })
            } catch (error) {
              console.error('Failed to refresh Discord team cards after deletion:', error)
            }
          })
        }
      },
      () => { invalidateTeamsCache() },
    ],
    beforeValidate: [
      checkTeamEdit,
      async ({ data, operation, originalDoc }) => {
        // Ensure slug is always generated from name if missing
        if (data?.name && !data?.slug && (!originalDoc?.slug || 'slug' in data)) {
          data.slug = formatSlug(data.name)
        }
        return data
      },
    ],
    beforeChange: [
      async ({ data, req, operation, originalDoc }) => {
        // Only the card service assigns or clears message IDs. A stale form must not restore an old slot.
        if (operation === 'update' && !req.context?.skipDiscordUpdate) {
          data.discordCardMessageId = originalDoc?.discordCardMessageId
          data.discordFaceitUpdateMessageId = originalDoc?.discordFaceitUpdateMessageId
        }

        // Cache logo filename for fast list view display
        if (data.logo && typeof data.logo === 'number') {
          try {
            const logoAsset = await req.payload.findByID({
              collection: 'graphics-assets',
              id: data.logo,
            })
            if (logoAsset?.filename) {
              data.logoFilename = logoAsset.filename
            }
          } catch (e) {
            // Ignore errors, keep existing logoFilename
          }
        } else if (data.logo === null) {
          data.logoFilename = null
        }
        
        const faceit = { ...originalDoc, ...data }
        const leagueId = relId(faceit.currentFaceitLeague)
        if (operation === 'update' && originalDoc?.id && (
          leagueId !== relId(originalDoc.currentFaceitLeague) ||
          faceit.faceitEnabled !== originalDoc.faceitEnabled ||
          faceit.faceitTeamId !== originalDoc.faceitTeamId
        )) {
          if (faceit.faceitEnabled && leagueId && faceit.faceitTeamId) {
            const league = await req.payload.findByID({ collection: 'faceit-leagues', id: leagueId, req, depth: 0 })
            const season = await selectFaceitSeason(req.payload, req, originalDoc.id, faceit.faceitTeamId, league)
            data.currentFaceitSeason = season.id
          } else {
            await req.payload.update({
              collection: 'faceit-seasons', req,
              where: { and: [{ team: { equals: originalDoc.id } }, { isActive: { equals: true } }] },
              data: { isActive: false },
            })
            data.currentFaceitSeason = null
          }
        }

        return data
      },
    ],
    afterRead: [
      async ({ doc, req }) => {
        // Add metadata to indicate if this item is read-only for the current user.
        // Reuses the collection's own update-access check (staff, or team access on this id).
        const canEdit = await teamManager()({ req, id: doc.id } as never)
        return { ...doc, _isReadOnly: canEdit !== true }
      },
      async ({ doc, req }) => {
        // DISABLED: This hook was overwriting correctly populated Person names
        // Payload's depth parameter already handles relationship population correctly
        // This hook was causing Person names to be replaced with stale/incorrect data
        
        // Just return the doc as-is - Payload has already populated relationships correctly
        return doc
      },
    ],
  },
}

