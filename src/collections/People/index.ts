import type { CollectionConfig } from 'payload'
import { APIError } from 'payload'

import { authenticated } from '../../access/authenticated'
import { anyone } from '../../access/anyone'
import { TITLES, TITLE_BY_VALUE, REGIONS, ROLE_VALUES, ROLE_LABELS, type TitleValue } from '@/access/titles'
import { withAccess, hideUnless, resolveAccessForReq, adminOnly, hasDepartment } from '@/access'
import { auditPeopleChanges } from './hooks/auditAccessChanges'
import { refreshDiscordStaff, removeDiscordStaff } from './hooks/refreshDiscordDirectory'
import { syncTwitchStreamer } from './hooks/syncTwitchStreamer'
import { createAccessAllowsData, enforceDiscordIdOnCreate } from './hooks/enforceDiscordId'
import { raiseRoleForTitles, enforcePersonAccessChange, personAccessFieldUpdate, authenticatedRead } from './hooks/titlesAndRole'
import { formatSlug } from './slug'
import { createAuditLogDeleteHook } from '../../utilities/auditLogger'
import { trackLogin, trackLogout } from '../../utilities/sessionTracker'

const isOwner = (user: any, docId: any): boolean => {
  if (!user || !docId) return false
  return String(user.id) === String(docId)
}

/** Admin or staff-manager: the resolver already grants staff full lead access everywhere. */
const managerOnly = async ({ req }: any): Promise<boolean> => {
  if (!req.user) return false
  const access = await resolveAccessForReq(req)
  return access?.canManagePeople ?? false
}

const ownerOrManager = async ({ req, doc }: any): Promise<boolean> => {
  if (!req.user) return false
  if (isOwner(req.user, doc?.id)) return true
  const access = await resolveAccessForReq(req)
  return access?.canManagePeople ?? false
}

const adminOrPugAdmin = async ({ req }: any): Promise<boolean> => {
  if (!req.user) return false
  const access = await resolveAccessForReq(req)
  if (!access) return false
  return access.canManagePeople || hasDepartment(access, 'pug')
}

export const People: CollectionConfig = {
  slug: 'people',
  labels: {
    singular: 'Person',
    plural: 'People',
  },
  auth: {
    tokenExpiration: 28800,
    // Discord-created rows have no email. username = discordId satisfies Payload's
    // "username or email" rule. Email login stays for break-glass admins.
    loginWithUsername: {
      allowEmailLogin: true,
      requireEmail: false,
      requireUsername: false,
    },
  },
  access: {
    admin: authenticated,
    create: withAccess((a, { data }) => (a.canManagePeople || a.teamIds.size > 0) && createAccessAllowsData(data as any)),
    delete: adminOnly,
    read: anyone,
    update: withAccess((a, { req }) => (a.canManagePeople || a.leadDepartments.length > 0 || a.departments.pug !== 'none' ? true : { id: { equals: req.user!.id } })),
  },
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['name', 'role', 'staffPositions', 'teams', 'updatedAt'],
    description: 'All people in the organization - players, staff, casters, and users. This is the single identity for login, profiles, and team membership.',
    group: 'Organization',
    listSearchableFields: ['name', 'slug', 'email'],
    baseListFilter: () => {
      // Rows a merge archived are husks: their identity was released to the person they were
      // merged into. They stay in the database so anything still pointing at them reads, but
      // they are not people any more, so they do not belong in the list. The merge tool's
      // "archived rows" panel is where they are reviewed and removed.
      return { mergedInto: { exists: false } }
    },
    hidden: hideUnless((a) => a.canManagePeople || a.teamIds.size > 0 || a.canPickMembers),
    components: {
      beforeList: [
        '@/components/UserManagementTabs#default',
        '@/components/PeopleListRedirect#default',
      ],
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
              basePath: '/players',
            },
          },
        },
      },
    },
    // ── PROFILE TAB ──
    {
      type: 'tabs',
      tabs: [
        {
          label: 'Profile',
          fields: [
            {
              name: 'name',
              type: 'text',
              required: true,
              access: {
                update: managerOnly,
              },
              admin: {
                description: 'Full display name. This name will be used across all teams and staff positions.',
              },
            },
            {
              name: 'pronouns',
              type: 'text',
              access: {
                update: ownerOrManager,
              },
              admin: {
                description: 'Pronouns (e.g., he/him, she/her, they/them)',
                placeholder: 'e.g., he/him',
              },
            },
            {
              name: 'pronunciation',
              type: 'text',
              access: {
                update: ownerOrManager,
              },
              admin: {
                description: 'Name pronunciation guide for casters and production',
                placeholder: 'e.g., "VOL-ens" or "rhymes with fence"',
              },
            },
            {
              name: 'bio',
              type: 'textarea',
              access: {
                update: ownerOrManager,
              },
              admin: {
                description: 'Optional biography or description',
              },
            },
            {
              name: 'photo',
              type: 'upload',
              relationTo: 'media',
              access: {
                update: ownerOrManager,
              },
              admin: {
                description: 'Profile photo (optional)',
              },
            },
            {
              name: 'socialLinks',
              type: 'group',
              access: {
                update: ownerOrManager,
              },
              admin: {
                description: 'Social media links displayed on player pages.',
              },
              fields: [
                { name: 'twitter', type: 'text', admin: { description: 'Twitter/X profile URL' } },
                { name: 'twitch', type: 'text', admin: { description: 'Twitch channel URL' } },
                { name: 'youtube', type: 'text', admin: { description: 'YouTube channel URL' } },
                { name: 'instagram', type: 'text', admin: { description: 'Instagram profile URL' } },
                { name: 'tiktok', type: 'text', admin: { description: 'TikTok profile URL' } },
                {
                  name: 'customLinks',
                  type: 'array',
                  admin: { description: 'Additional social media or personal links' },
                  fields: [
                    { name: 'label', type: 'text', required: true, admin: { description: 'Display name (e.g., "Discord", "Website")' } },
                    { name: 'url', type: 'text', required: true, admin: { description: 'Full URL' } },
                  ],
                },
              ],
            },
            {
              name: 'gameAliases',
              type: 'array',
              label: 'Game Aliases',
              access: { update: managerOnly },
              admin: { description: 'In-game names for automatic scrim stat attribution.' },
              fields: [
                { name: 'alias', type: 'text', required: true, admin: { description: 'In-game name exactly as it appears in scrim logs' } },
              ],
            },
            {
              name: 'notes',
              type: 'textarea',
              access: { update: managerOnly },
              admin: { description: 'Internal notes about this person (not displayed publicly)' },
            },
          ],
        },
        // ── ACCOUNT TAB ──
        {
          label: 'Account',
          fields: [
            {
              name: 'titles',
              type: 'array',
              label: 'Titles',
              admin: { description: 'Staff titles. Each grants its department; the lead flag grants lead level. Order is display order.' },
              access: {
                read: () => true,
                create: personAccessFieldUpdate,
                update: personAccessFieldUpdate,
              },
              fields: [
                {
                  name: 'title',
                  type: 'select',
                  required: true,
                  options: TITLES.map((t) => ({ label: t.label, value: t.value })),
                },
                {
                  name: 'isLead',
                  type: 'checkbox',
                  defaultValue: false,
                  admin: { condition: (_data, siblingData) => Boolean(siblingData?.title && TITLE_BY_VALUE[siblingData.title as TitleValue]?.leadLabel) },
                },
                {
                  name: 'regions',
                  type: 'select',
                  hasMany: true,
                  options: REGIONS.map((r) => ({ label: r.label, value: r.value })),
                  admin: { condition: (_data, siblingData) => siblingData?.title === 'region-lead' },
                },
              ],
            },
            {
              name: 'role',
              type: 'select',
              required: false,
              admin: {
                description: 'Determines CMS access level. Only set for people who log in.',
              },
              access: {
                read: ({ req: { user } }) => Boolean(user),
                create: personAccessFieldUpdate,
                update: personAccessFieldUpdate,
              },
              options: ROLE_VALUES.map((value) => ({ label: ROLE_LABELS[value], value })),
            },
            {
              name: 'avatar',
              type: 'upload',
              relationTo: 'media',
              admin: { description: 'Profile picture for your account' },
            },
            {
              name: 'linkDiscord',
              type: 'ui',
              admin: {
                components: {
                  Field: '@/components/LinkDiscordButton',
                },
              },
            },
            {
              name: 'teamAccess',
              type: 'relationship',
              relationTo: 'teams',
              hasMany: true,
              label: 'Access-only teams',
              admin: {
                description: 'Grants manager rights on these teams without showing the person on the site. Membership (roster, staff slots) is set on the team.',
              },
              access: {
                read: authenticatedRead,
                create: personAccessFieldUpdate,
                update: personAccessFieldUpdate,
              },
            },
            {
              name: 'departments',
              type: 'group',
              label: 'Extra access (beyond titles)',
              admin: {
                description: 'Additive overrides. Titles already grant their departments; tick these only for access a title does not cover.',
              },
              access: {
                // Readable by any authenticated user: these are capability
                // flags that client UI (tab bars, nav) must gate on for the
                // logged-in user themself. Updates stay admin-only.
                read: ({ req: { user } }) => Boolean(user),
                create: personAccessFieldUpdate,
                update: personAccessFieldUpdate,
              },
              fields: [
                { name: 'isProductionStaff', type: 'checkbox', label: 'Production Staff', admin: { description: 'Grants access to Production Dashboard' } },
                { name: 'isSocialMediaStaff', type: 'checkbox', label: 'Social Media Staff', defaultValue: false, admin: { description: 'Grants access to Social Media Dashboard' } },
                { name: 'isGraphicsStaff', type: 'checkbox', label: 'Graphics Staff', defaultValue: false, admin: { description: 'Grants access to Graphics Dashboard' } },
                { name: 'isVideoStaff', type: 'checkbox', label: 'Video Editing Staff', defaultValue: false, admin: { description: 'Grants access to Video Editing Dashboard' } },
                { name: 'isEventsStaff', type: 'checkbox', label: 'Events Staff', defaultValue: false, admin: { description: 'Grants access to Events Dashboard' } },
                { name: 'isScoutingStaff', type: 'checkbox', label: 'Scouting Staff', defaultValue: false, admin: { description: 'Grants access to Scouting Dashboard' } },
                { name: 'isContentCreator', type: 'checkbox', label: 'Content Creator', defaultValue: false, admin: { description: 'Streams appear in Creator Live channel instead of Player Live' } },
                { name: 'isPugAdmin', type: 'checkbox', label: 'PUG Administrator', defaultValue: false, admin: { description: 'Grants access to PUG management' } },
                { name: 'canUploadExternalScrims', type: 'checkbox', label: 'External Scrim Uploader', defaultValue: false, admin: { description: 'Can upload and view scrim logs for teams outside the org (e.g. coaching another team)' } },
              ],
            },
          ],
        },
        // ── PUG TAB ──
        {
          label: 'PUG',
          description: 'Pick-Up Game registration and status',
          fields: [
            {
              name: 'pugBattleTag',
              type: 'text',
              label: 'Battle Tag',
              access: {
                update: async ({ req, doc }) => {
                  if (!req.user) return false
                  if (await adminOrPugAdmin({ req })) return true
                  return isOwner(req.user, doc?.id)
                },
              },
              admin: { description: 'OW BattleTag (e.g., Player#1234). Shown to the match host for in-game invites.', placeholder: 'e.g., Player#1234' },
            },
            {
              name: 'pugTiers',
              type: 'select',
              label: 'PUG Tiers',
              hasMany: true,
              access: { update: adminOrPugAdmin },
              options: [
                { label: 'Open', value: 'open' },
                { label: 'Invite', value: 'invite' },
              ],
              admin: { description: 'Which PUG tiers this player is registered for.' },
            },
            {
              name: 'pugApprovedRoles',
              type: 'select',
              label: 'Approved Roles',
              hasMany: true,
              access: { update: adminOrPugAdmin },
              options: [
                { label: 'Tank', value: 'tank' },
                { label: 'Flex DPS', value: 'flex-dps' },
                { label: 'Hitscan DPS', value: 'hitscan-dps' },
                { label: 'Flex Support', value: 'flex-support' },
                { label: 'Main Support', value: 'main-support' },
              ],
              admin: { description: 'Roles approved for invite-tier queuing.' },
            },
            {
              name: 'pugInviteRegions',
              type: 'select',
              label: 'Invite Regions',
              hasMany: true,
              access: { update: adminOrPugAdmin },
              options: [
                { label: 'NA', value: 'na' },
                { label: 'EMEA', value: 'emea' },
                { label: 'Pacific', value: 'pacific' },
                { label: 'SA', value: 'sa' },
              ],
              admin: {
                description: 'Which invite-tier regions this player has access to.',
                condition: (data) => data?.pugTiers?.includes('invite'),
              },
            },
            {
              name: 'pugRegisteredDate',
              type: 'date',
              label: 'Registered Date',
              access: { update: adminOrPugAdmin },
              admin: { readOnly: true, description: 'Auto-set on PUG registration.' },
            },
            {
              name: 'pugInvitedBy',
              type: 'relationship',
              label: 'Invited By',
              relationTo: 'people',
              access: { update: adminOrPugAdmin },
              admin: {
                description: 'The admin who invited this player to the invite tier.',
                condition: (data) => data?.pugTiers?.includes('invite'),
              },
            },
            {
              name: 'pugActiveBan',
              type: 'group',
              label: 'Active Cooldown Ban',
              access: { update: adminOrPugAdmin },
              admin: { description: 'Current active cooldown ban, if any.' },
              fields: [
                { name: 'bannedUntil', type: 'date', admin: { description: 'Ban expires at this time.' } },
                { name: 'reason', type: 'text', admin: { description: 'Reason for the ban.' } },
              ],
            },
            {
              name: 'pugBanOffenseCount',
              type: 'number',
              label: 'Ban Offense Count',
              defaultValue: 0,
              access: { update: adminOrPugAdmin },
              admin: { readOnly: true, description: 'Cumulative ban offense count. Escalates ban duration. Never resets.' },
            },
          ],
        },
      ],
    },
    // ── SIDEBAR FIELDS ──
    {
      name: 'slug',
      type: 'text',
      required: false,
      unique: true,
      index: true,
      access: { update: managerOnly },
      admin: {
        position: 'sidebar',
        description: 'Auto-generated from name. You can customize it if needed.',
      },
    },
    {
      name: 'discordId',
      type: 'text',
      index: true,
      access: {
        update: managerOnly,
      },
      admin: {
        position: 'sidebar',
        readOnly: true,
        description: 'Discord User ID (17-19 digits). Set via Discord OAuth or manually by admins.',
      },
      validate: (value: any) => {
        if (!value) return true
        if (!/^\d{17,19}$/.test(value)) {
          return 'Discord ID must be 17-19 digits'
        }
        return true
      },
    },
    {
      name: 'discordAltIds',
      type: 'array',
      label: 'Other Discord accounts',
      labels: { singular: 'Discord account', plural: 'Discord accounts' },
      access: {
        update: managerOnly,
      },
      admin: {
        position: 'sidebar',
        description: 'Extra Discord accounts this person signs in with. A login with one of these lands on this profile instead of making a new one.',
        condition: (_data: any, _sibling: any, { user }: any) => !!user,
      },
      fields: [
        {
          name: 'discordId',
          type: 'text',
          required: true,
          validate: (value: any) => {
            if (!value) return 'Discord ID is required'
            if (!/^\d{17,19}$/.test(value)) return 'Discord ID must be 17-19 digits'
            return true
          },
        },
        {
          name: 'note',
          type: 'text',
          admin: { description: 'Optional: where this account came from (e.g. "old account, merged 2026-09-17")' },
        },
      ],
    },
    {
      name: 'discordUsername',
      type: 'text',
      admin: {
        position: 'sidebar',
        readOnly: true,
        description: 'Discord username, refreshed on every Discord login.',
      },
    },
    {
      name: 'discordAvatar',
      type: 'text',
      admin: { hidden: true, description: 'Discord avatar hash, refreshed on login.' },
    },
    {
      name: 'isInactive',
      type: 'checkbox',
      defaultValue: false,
      index: true,
      access: { update: managerOnly },
      admin: {
        position: 'sidebar',
        description: 'Hidden from pickers and the unlinked list. Historical rosters still show this person.',
      },
    },
    {
      name: 'mergedInto',
      type: 'relationship',
      relationTo: 'people',
      admin: {
        position: 'sidebar',
        readOnly: true,
        description: 'Set when this row was merged into another person.',
      },
    },
    {
      name: 'showInLiveStreamers',
      type: 'checkbox',
      defaultValue: false,
      access: { update: managerOnly },
      label: 'Approved for the live roster',
      admin: {
        position: 'sidebar',
        description:
          'Manager approval. With this on, the Twitch link in Social Links puts the person on the Discord live roster and elmt.gg/live. Off by default so registrants cannot add themselves.',
      },
    },
    {
      // Me > Guides: which sections this person ticked off and whether they
      // dismissed the dashboard card. Written only through /api/my-guides/progress.
      name: 'guideProgress',
      type: 'json',
      access: {
        update: async ({ req, doc }: any) => {
          if (!req.user) return false
          if (doc && String(req.user.id) === String(doc.id)) return true
          const access = await resolveAccessForReq(req)
          return access?.isAdmin ?? false
        },
      },
      admin: { hidden: true },
    },
    {
      name: 'staffPositions',
      type: 'ui',
      admin: { components: { Cell: '@/components/PeopleListColumns/StaffPositionsCell' } },
    },
    {
      name: 'teams',
      type: 'ui',
      admin: { components: { Cell: '@/components/PeopleListColumns/TeamsCell' } },
    },
  ],
  hooks: {
    afterChange: [auditPeopleChanges, syncTwitchStreamer, refreshDiscordStaff],
    afterDelete: [createAuditLogDeleteHook('people'), removeDiscordStaff],
    afterLogin: [
      async ({ req, user }) => {
        if (user && req.payload) {
          const payload = req.payload
          const userData = user as any
          setTimeout(() => {
            trackLogin(payload, userData, req).catch((err) => {
              console.error('[Session Tracker] Deferred trackLogin failed:', err)
            })
          }, 100)
        }
      },
    ],
    beforeLogin: [
      ({ user }) => {
        // A merged or deactivated row keeps its credentials so history stays readable, but it
        // must never mint a session: the live person is whoever it was merged into.
        if ((user as any).isInactive || (user as any).mergedInto) {
          throw new APIError('This account has been archived', 403, undefined, true)
        }
        return user
      },
    ],
    afterLogout: [
      async ({ req }) => {
        if (req.user && req.payload) {
          await trackLogout(req.payload, req.user.id)
        }
      },
    ],
    beforeChange: [
      ({ data, originalDoc }) => {
        if (data) raiseRoleForTitles(data, originalDoc)
        return data
      },
      async ({ data, operation, req, originalDoc }) => {
        // username mirrors discordId (it is what Payload logs Discord rows in with), so
        // unlinking Discord has to release the username too. A stale one would keep the unique
        // index busy and block the real owner of that Discord ID from ever signing in.
        if (data && operation === 'update' && 'discordId' in data && !data.discordId && originalDoc?.discordId) {
          data.username = null
        }
        if (data) {
          if (!data.name || data.name === null || data.name === undefined || String(data.name).trim() === '') {
            if (operation === 'update' && originalDoc?.id) {
              if (originalDoc?.name && String(originalDoc.name).trim() !== '') {
                data.name = String(originalDoc.name)
              }
            }
            if (!data.name || String(data.name).trim() === '') {
              if (data.slug && String(data.slug).trim() !== '') {
                data.name = String(data.slug)
              } else {
                data.name = 'Untitled'
              }
            }
          }
          data.name = String(data.name || '').trim() || 'Untitled'
        }
        return data
      },
    ],
    beforeValidate: [
      async ({ data, operation, req, originalDoc }) => {
        await enforceDiscordIdOnCreate({
          operation,
          data,
          context: req.context as any,
          countPeople: async () => (await req.payload.count({ collection: 'people', overrideAccess: true })).totalDocs,
        })

        if (operation === 'create') {
          if (data && !data.name) {
            throw new Error('Name is required when creating a person')
          }
        }

        if (operation === 'update' && originalDoc) {
          if (data && !data.name && originalDoc.name) {
            data.name = originalDoc.name
          }
          if (data && !data.role && originalDoc.role) {
            data.role = originalDoc.role
          }
        }

        if (data && data.name) {
          if (!data.slug || String(data.slug).trim() === '') {
            const existingSlug = originalDoc?.slug
            if (existingSlug && String(existingSlug).trim() !== '') {
              data.slug = formatSlug(existingSlug)
            } else {
              data.slug = formatSlug(data.name)
            }
          } else {
            data.slug = formatSlug(data.slug)
          }
        }

        if (req.user && (operation === 'create' || originalDoc)) {
          await enforcePersonAccessChange({ req, data, originalDoc, operation })
        }

        if (operation === 'update' && originalDoc) {
          const actorAccess = await resolveAccessForReq(req)
          const canEditPug = actorAccess ? actorAccess.isAdmin || actorAccess.departments.pug !== 'none' : true
          if (!canEditPug && data) {
            const pugFields = ['pugTiers', 'pugApprovedRoles', 'pugInviteRegions', 'pugRegisteredDate', 'pugInvitedBy', 'pugActiveBan', 'pugBanOffenseCount'] as const
            for (const field of pugFields) {
              if (field in data) {
                data[field] = originalDoc[field]
              }
            }
          }
        }

        return data
      },
    ],
    afterRead: [
      async ({ doc, req }) => {
        if (!doc || typeof doc !== 'object') return doc
        if (!doc.name || String(doc.name).trim() === '') {
          if (doc.slug && String(doc.slug).trim() !== '') {
            doc.name = String(doc.slug)
          } else if (doc.id) {
            doc.name = `Person ${doc.id}`
          } else {
            doc.name = 'Untitled'
          }
        }
        return doc
      },
    ],
  },
  timestamps: true,
}
