import type { GlobalConfig } from 'payload'
import { department, hideUnless, hasDepartment, resolveAccess } from '@/access'

/** Shown only to production leads (department leads, and staff who lead every department). */
const productionLeadCondition = (_data: any, _siblingData: any, { user }: { user: any }) => {
  if (!user) return false
  return hasDepartment(resolveAccess(user, []), 'production', 'lead')
}

export const ProductionDashboard: GlobalConfig = {
  slug: 'production-dashboard',
  label: 'Production Dashboard',
  admin: {
    description: 'Manage weekly match coverage, staff assignments, and broadcast schedule',
    group: 'Departments',
    hidden: hideUnless((a) => a.departments.production !== 'none'),
    hideAPIURL: true,
    components: {
      views: {
        edit: {
          root: {
            Component: '@/components/ProductionDashboardView#default',
          },
        },
      },
    },
  },
  fields: [
    {
      name: 'scheduleStaffChannelId',
      type: 'text',
      label: 'Broadcast schedule: staff channel',
      admin: {
        description: 'Discord channel that receives the internal weekly broadcast schedule (with staff pings).',
        condition: productionLeadCondition,
      },
      validate: (value: any) => {
        if (!value) return true
        if (!/^\d{17,20}$/.test(value)) return 'Must be a valid Discord Channel ID (17-20 digits)'
        return true
      },
    },
    {
      name: 'schedulePublicChannelId',
      type: 'text',
      label: 'Broadcast schedule: announcements channel',
      admin: {
        description: 'Discord channel that receives the public weekly broadcast schedule.',
        condition: productionLeadCondition,
      },
      validate: (value: any) => {
        if (!value) return true
        if (!/^\d{17,20}$/.test(value)) return 'Must be a valid Discord Channel ID (17-20 digits)'
        return true
      },
    },
    {
      name: 'streamChannels',
      type: 'array',
      label: 'Stream channels',
      admin: {
        description: 'Offered when someone presses Announce on the staff schedule post. The announcement goes to the announcements channel above.',
        condition: productionLeadCondition,
      },
      fields: [
        { name: 'label', type: 'text', required: true, admin: { placeholder: 'e.g. elmt_gg_2' } },
        {
          name: 'url',
          type: 'text',
          required: true,
          admin: { placeholder: 'https://www.twitch.tv/elmt_gg_2' },
          validate: (value: any) => {
            if (!value) return 'URL is required'
            if (!/^https?:\/\/\S+$/.test(value)) return 'Must be a full link starting with https://'
            return true
          },
        },
      ],
    },
    {
      name: 'streamPingRoleId',
      type: 'text',
      label: 'Stream announcement ping role',
      admin: {
        description: 'Discord role pinged by stream announcements (the Stream Ping role). Leave empty to use the default.',
        condition: productionLeadCondition,
      },
      validate: (value: any) => {
        if (!value) return true
        if (!/^\d{17,20}$/.test(value)) return 'Must be a valid Discord Role ID (17-20 digits)'
        return true
      },
    },
    {
      // Which Discord messages back the current week's schedule post. Written by
      // the schedule post service so later edits update in place. Not for hand editing.
      name: 'schedulePost',
      type: 'group',
      admin: { hidden: true },
      fields: [
        { name: 'week', type: 'text' },
        { name: 'staffMessageIds', type: 'text' },
        { name: 'publicMessageIds', type: 'text' },
        { name: 'matchIds', type: 'text' },
        { name: 'postedAt', type: 'date' },
        { name: 'postedBy', type: 'text' },
      ],
    },
    {
      name: 'rescheduleNotificationChannels',
      type: 'array',
      label: 'Reschedule Notification Channels',
      admin: {
        description: 'Discord channels that receive notifications when matches are rescheduled. Add channel IDs from any Discord server the bot is in.',
        condition: productionLeadCondition,
      },
      fields: [
        {
          name: 'channelId',
          type: 'text',
          required: true,
          admin: {
            placeholder: 'Discord Channel ID (e.g. 1234567890123456789)',
            description: 'Right-click a channel in Discord → Copy Channel ID',
          },
          validate: (value: any) => {
            if (!value) return 'Channel ID is required'
            if (!/^\d{17,20}$/.test(value)) return 'Must be a valid Discord Channel ID (17-20 digits)'
            return true
          },
        },
        {
          name: 'label',
          type: 'text',
          required: true,
          admin: {
            placeholder: 'e.g. Production Alerts, Social Media Updates',
            description: 'A friendly name to identify this channel',
          },
        },
      ],
    },
  ],
  access: {
    read: department('production'),
    update: department('production', 'lead'),
  },
}
