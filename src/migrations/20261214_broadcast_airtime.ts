import { type MigrateDownArgs, type MigrateUpArgs, sql } from '@payloadcms/db-postgres'

// A selection is only a plan. Leave old broadcasts unconfirmed until a lead verifies them.
export async function up({ db }: MigrateUpArgs) {
  await db.execute(
    sql`ALTER TABLE matches ADD COLUMN IF NOT EXISTS broadcast_aired_at timestamptz(3)`,
  )
}

export async function down({ db }: MigrateDownArgs) {
  await db.execute(sql`ALTER TABLE matches DROP COLUMN IF EXISTS broadcast_aired_at`)
}
