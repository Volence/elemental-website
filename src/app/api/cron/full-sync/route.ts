import { NextResponse } from 'next/server'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import { syncAllTeams, summarizeSync, syncPlayoffs } from '@/utilities/faceitSync'
import { startCronJob, completeCronJob, failCronJob } from '@/utilities/cronLogger'

let syncInProgress = false

export async function POST(request: Request) {
  let cronJobRunId: number | string | undefined

  try {
    // Authenticate cron request
    const cronSecret = request.headers.get('x-cron-secret')

    if (!cronSecret || cronSecret !== process.env.CRON_SECRET) {
      console.error('[Full Sync] Unauthorized: Invalid or missing cron secret')
      return NextResponse.json(
        { success: false, error: 'Unauthorized' },
        { status: 401 }
      )
    }

    if (syncInProgress) {
      console.warn('[Full Sync] Skipping - previous sync still running')
      return NextResponse.json(
        { success: false, error: 'Sync already in progress' },
        { status: 409 }
      )
    }
    syncInProgress = true
    
    
    const payload = await getPayload({ config: await configPromise })
    
    // Start tracking this cron job run
    cronJobRunId = await startCronJob(payload, 'full-sync')
    
    const results = await syncAllTeams({ refreshChannel: false })
    const { total, successful, failed, matchesCreated, matchesUpdated } = summarizeSync(results)
    // Post-season games can continue after all regular leagues have closed.
    const playoffs = await syncPlayoffs()
    const overallSuccess = failed === 0 && playoffs.success
    const summary = {
      success: overallSuccess,
      teamsTotal: total,
      syncResults: { successful, failed, standingsPending: results.filter(r => r.standingsPending).length },
      matchStats: {
        created: matchesCreated + playoffs.matchesCreated,
        updated: matchesUpdated + playoffs.matchesUpdated,
      },
      playoffs, timestamp: new Date().toISOString(), results,
    }
    if (cronJobRunId) {
      if (overallSuccess) {
        await completeCronJob(payload, cronJobRunId, summary)
      } else {
        const errorMsg = [failed && failed + ' of ' + total + ' teams failed to sync', playoffs.error].filter(Boolean).join(', ')
        await failCronJob(payload, cronJobRunId, errorMsg, summary)
      }
    }
    
    syncInProgress = false
    return NextResponse.json(summary, { status: overallSuccess ? 200 : 502 })

  } catch (error: any) {
    syncInProgress = false
    console.error('[Full Sync] Fatal error:', error)

    // Mark cron job as failed
    if (cronJobRunId) {
      const payload = await getPayload({ config: await configPromise })
      await failCronJob(payload, cronJobRunId, error.message || 'Internal server error')
    }

    return NextResponse.json(
      { success: false, error: error.message || 'Internal server error' },
      { status: 500 }
    )
  }
}

