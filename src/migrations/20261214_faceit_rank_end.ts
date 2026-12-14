import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db }: MigrateUpArgs) {
  await db.execute(
    sql`ALTER TABLE faceit_seasons ADD COLUMN IF NOT EXISTS standings_rank_end numeric`,
  )
}

export async function down({ db }: MigrateDownArgs) {
  await db.execute(sql`ALTER TABLE faceit_seasons DROP COLUMN IF EXISTS standings_rank_end`)
}
