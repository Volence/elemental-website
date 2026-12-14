import type { Client } from 'discord.js'
import type { Payload } from 'payload'
import { getDiscordClient, shutdownDiscordBot } from '../bot'
import { setupInteractionHandlers } from '../handlers/interactions'
import { setupLogging } from '../logging'
import { serviceHealth } from '../serviceHealth'
import { startCalendarChannelRefresh, stopCalendarChannelRefresh } from '../commands/calendar'
import { startThreadKeepAlive, stopThreadKeepAlive } from './threadKeepAlive'
import { startTwitchLiveRoster, stopTwitchLiveRoster } from './twitchLiveRoster'
import { startSocialDailyPing, stopSocialDailyPing } from './socialDailyPing'
import { startCalendarRelease, stopCalendarRelease } from './calendarRelease'
import { startWeeklySchedulePost, stopWeeklySchedulePost } from './productionSchedulePost'
import { startPugVoiceSweep, stopPugVoiceSweep } from './pugVoice'

let cleanup: (() => void) | undefined

/** Startup and the admin restart route must start the same services. */
export function startDiscordServices(client: Client, payload: Payload) {
  if (cleanup || client !== getDiscordClient()) return
  setupInteractionHandlers()
  const stopLogging = setupLogging(client, payload)
  cleanup = () => {
    stopLogging()
    stopThreadKeepAlive()
    stopTwitchLiveRoster()
    stopSocialDailyPing()
    stopCalendarRelease()
    stopCalendarChannelRefresh()
    stopWeeklySchedulePost()
    stopPugVoiceSweep()
    serviceHealth.stopStalenessChecker()
  }
  ;(globalThis as typeof globalThis & { __shutdownCleanups?: (() => Promise<void>)[] }).__shutdownCleanups = [shutdownDiscordBot]
  startThreadKeepAlive()
  startTwitchLiveRoster()
  startSocialDailyPing()
  startCalendarRelease()
  startCalendarChannelRefresh()
  startWeeklySchedulePost()
  startPugVoiceSweep()
  serviceHealth.register('calendar-release', 5 * 60_000)
  serviceHealth.register('twitch-roster', 3 * 60_000)
  serviceHealth.register('thread-keepalive', 2 * 60 * 60_000)
  // The heartbeat tracks the minute check even on days with no reminder.
  serviceHealth.register('social-daily-ping', 60_000)
  serviceHealth.startStalenessChecker()
}

export function stopDiscordServices() {
  cleanup?.()
  cleanup = undefined
}
