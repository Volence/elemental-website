import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs) {
  await db.execute(sql`
    ALTER TABLE production_dashboard ADD COLUMN IF NOT EXISTS schedule_post_week varchar;
    UPDATE production_dashboard d SET schedule_post_week = (
      SELECT to_char(min(week_start), 'YYYY-MM-DD')
      FROM (
        SELECT date_trunc('week', m.date AT TIME ZONE 'America/New_York') AS week_start
        FROM matches m WHERE m.id::text = ANY(string_to_array(d.schedule_post_match_ids, ','))
      ) weeks HAVING min(week_start) = max(week_start)
    ) WHERE d.schedule_post_week IS NULL AND d.schedule_post_match_ids IS NOT NULL;
  `)
}

export async function down({ db }: MigrateDownArgs) {
  await db.execute(sql`ALTER TABLE production_dashboard DROP COLUMN IF EXISTS schedule_post_week`)
}
