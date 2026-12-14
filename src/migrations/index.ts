import * as scheduleWeek from "./20261214_schedule_week";
import * as faceitRankEnd from "./20261214_faceit_rank_end";
import * as broadcastAired from "./20261214_broadcast_airtime";
import * as migration_20251217_055734 from "./20251217_055734";
import * as migration_20260904_production_schedule_post from "./20260904_production_schedule_post";
import * as migration_20260907_production_roles_multi from "./20260907_production_roles_multi";
import * as migration_20260907_production_roles_drop_columns from "./20260907_production_roles_drop_columns";
import * as migration_20260908_availability_calendar_drift from "./20260908_availability_calendar_drift";
import * as migration_20260916_stream_announce from "./20260916_stream_announce";
import * as migration_20260917_discord_alt_ids from "./20260917_discord_alt_ids";
import * as migration_20261001_placeholder_staff from "./20261001_placeholder_staff";
import * as migration_20261001_hero_role_damage from "./20261001_hero_role_damage";
import * as migration_20261010_people_reset_password_requested_at from "./20261010_people_reset_password_requested_at";
import * as migration_20260904_teams_faceit_withdrawn from "./20260904_teams_faceit_withdrawn";
import * as migration_20251218_130100 from "./20251218_130100";
import * as migration_20251222_190839_add_recruitment_collections from "./20251222_190839_add_recruitment_collections";
import * as migration_20251229_150200_add_complete_status from "./20251229_150200_add_complete_status";
import * as migration_20260113_201500_add_quick_scrims from "./20260113_201500_add_quick_scrims";
import * as migration_20260114_021700_add_scouting_wiki_phase1 from "./20260114_021700_add_scouting_wiki_phase1";
import * as migration_20260127_153700_add_flexible_team_fields from "./20260127_153700_add_flexible_team_fields";
import * as migration_20260207_235400_add_team_branding_colors from "./20260207_235400_add_team_branding_colors";
import * as migration_20260302_073000_migrate_themecolor_to_branding from "./20260302_073000_migrate_themecolor_to_branding";
import * as migration_20260322_add_new_regions from "./20260322_add_new_regions";
import * as migration_20260323_add_reschedule_detection from "./20260323_add_reschedule_detection";
import * as migration_20260411_add_reschedule_channels from "./20260411_add_reschedule_channels";
import * as migration_20260425_add_pug_seasons from "./20260425_add_pug_seasons";
import * as migration_20260425_add_pug_players from "./20260425_add_pug_players";
import * as migration_20260425_add_pug_matches from "./20260425_add_pug_matches";
import * as migration_20260425_add_pug_leaderboard from "./20260425_add_pug_leaderboard";
import * as migration_20260426_move_pug_offense_count from "./20260426_move_pug_offense_count";
import * as migration_20260426_add_pug_admin_to_users from "./20260426_add_pug_admin_to_users";
import * as migration_20260426_fix_pug_players_join_table_ids from "./20260426_fix_pug_players_join_table_ids";
import * as migration_20260427_add_pug_season_map_pool from "./20260427_add_pug_season_map_pool";
import * as migration_20260502_add_pug_season_queue_status from "./20260502_add_pug_season_queue_status";
import * as migration_20260502_add_missing_pug_schema from "./20260502_add_missing_pug_schema";
import * as migration_20260506_phase0_user_person_mapping from "./20260506_phase0_user_person_mapping";
import * as migration_20260506_phase1_add_auth_fields_to_people from "./20260506_phase1_add_auth_fields_to_people";
import * as migration_20260506_phase2_migrate_user_data_to_people from "./20260506_phase2_migrate_user_data_to_people";
import * as migration_20260506_phase3_remap_fk_references from "./20260506_phase3_remap_fk_references";
import * as migration_20260506_phase4_archive_old_tables from "./20260506_phase4_archive_old_tables";
import * as migration_20260529_add_last_schedule_role from "./20260529_add_last_schedule_role";
import * as migration_20260601_link_orphan_scrim_stats_to_people from "./20260601_link_orphan_scrim_stats_to_people";
import * as migration_20260605_add_pug_season_bot_enabled from "./20260605_add_pug_season_bot_enabled";
import * as migration_20260608_add_discord_clone_jobs from "./20260608_add_discord_clone_jobs";
import * as migration_20260609_add_discord_servers from "./20260609_add_discord_servers";
import * as migration_20260610_add_logging_settings from "./20260610_add_logging_settings";
import * as migration_20260610_add_discord_member_events from "./20260610_add_discord_member_events";
import * as migration_20260611_add_discord_logged_messages from "./20260611_add_discord_logged_messages";
import * as migration_20260702_add_next_week_release_day from "./20260702_add_next_week_release_day";
import * as migration_20260815_add_staff_roles_and_regions from "./20260815_add_staff_roles_and_regions";
import * as migration_20260902_social_media_tasks_merge from "./20260902_social_media_tasks_merge";
import * as migration_20260902_social_media_digest_records_daily_ping from "./20260902_social_media_digest_records_daily_ping";
import * as migration_20260902_identity_foundation_fields from "./20260902_identity_foundation_fields";
import * as migration_20260902_identity_duplicate_report from "./20260902_identity_duplicate_report";
import * as migration_20260903_identity_discord_id_unique from "./20260903_identity_discord_id_unique";
import * as migration_20260903_admin_page_views from "./20260903_admin_page_views";
import * as migration_20260903_discord_servers_workboard_channels from "./20260903_discord_servers_workboard_channels";
import * as migration_20260903_pug_sa_region from "./20260903_pug_sa_region";
import * as migration_20260903_faceit_intermediate_division from "./20260903_faceit_intermediate_division";
import * as migration_20260905_guides from "./20260905_guides";
import * as migration_20260905_titles_schema from "./20260905_titles_schema";
import * as migration_20260905_titles_data from "./20260905_titles_data";
import * as migration_20260906_titles_archive_staff_tables from "./20260906_titles_archive_staff_tables";

export const migrations = [
  {
    up: migration_20251217_055734.up,
    down: migration_20251217_055734.down,
    name: "20251217_055734"
  },
  {
    up: migration_20251218_130100.up,
    down: migration_20251218_130100.down,
    name: "20251218_130100",
  },
  {
    up: migration_20251222_190839_add_recruitment_collections.up,
    down: migration_20251222_190839_add_recruitment_collections.down,
    name: "20251222_190839_add_recruitment_collections",
  },
  {
    up: migration_20251229_150200_add_complete_status.up,
    down: migration_20251229_150200_add_complete_status.down,
    name: "20251229_150200_add_complete_status",
  },
  {
    up: migration_20260113_201500_add_quick_scrims.up,
    down: migration_20260113_201500_add_quick_scrims.down,
    name: "20260113_201500_add_quick_scrims",
  },
  {
    up: migration_20260114_021700_add_scouting_wiki_phase1.up,
    down: migration_20260114_021700_add_scouting_wiki_phase1.down,
    name: "20260114_021700_add_scouting_wiki_phase1",
  },
  {
    up: migration_20260127_153700_add_flexible_team_fields.up,
    down: migration_20260127_153700_add_flexible_team_fields.down,
    name: "20260127_153700_add_flexible_team_fields",
  },
  {
    up: migration_20260207_235400_add_team_branding_colors.up,
    down: migration_20260207_235400_add_team_branding_colors.down,
    name: "20260207_235400_add_team_branding_colors",
  },
  {
    up: migration_20260302_073000_migrate_themecolor_to_branding.up,
    down: migration_20260302_073000_migrate_themecolor_to_branding.down,
    name: "20260302_073000_migrate_themecolor_to_branding",
  },
  {
    up: migration_20260322_add_new_regions.up,
    down: migration_20260322_add_new_regions.down,
    name: "20260322_add_new_regions",
  },
  {
    up: migration_20260323_add_reschedule_detection.up,
    down: migration_20260323_add_reschedule_detection.down,
    name: "20260323_add_reschedule_detection",
  },
  {
    up: migration_20260411_add_reschedule_channels.up,
    down: migration_20260411_add_reschedule_channels.down,
    name: "20260411_add_reschedule_channels",
  },
  {
    up: migration_20260425_add_pug_seasons.up,
    down: migration_20260425_add_pug_seasons.down,
    name: "20260425_add_pug_seasons",
  },
  {
    up: migration_20260425_add_pug_players.up,
    down: migration_20260425_add_pug_players.down,
    name: "20260425_add_pug_players",
  },
  {
    up: migration_20260425_add_pug_matches.up,
    down: migration_20260425_add_pug_matches.down,
    name: "20260425_add_pug_matches",
  },
  {
    up: migration_20260425_add_pug_leaderboard.up,
    down: migration_20260425_add_pug_leaderboard.down,
    name: "20260425_add_pug_leaderboard",
  },
  {
    up: migration_20260426_move_pug_offense_count.up,
    down: migration_20260426_move_pug_offense_count.down,
    name: "20260426_move_pug_offense_count",
  },
  {
    up: migration_20260426_add_pug_admin_to_users.up,
    down: migration_20260426_add_pug_admin_to_users.down,
    name: "20260426_add_pug_admin_to_users",
  },
  {
    up: migration_20260426_fix_pug_players_join_table_ids.up,
    down: migration_20260426_fix_pug_players_join_table_ids.down,
    name: "20260426_fix_pug_players_join_table_ids",
  },
  {
    up: migration_20260427_add_pug_season_map_pool.up,
    down: migration_20260427_add_pug_season_map_pool.down,
    name: "20260427_add_pug_season_map_pool",
  },
  {
    up: migration_20260502_add_pug_season_queue_status.up,
    down: migration_20260502_add_pug_season_queue_status.down,
    name: "20260502_add_pug_season_queue_status",
  },
  {
    up: migration_20260502_add_missing_pug_schema.up,
    down: migration_20260502_add_missing_pug_schema.down,
    name: "20260502_add_missing_pug_schema",
  },
  {
    up: migration_20260506_phase0_user_person_mapping.up,
    down: migration_20260506_phase0_user_person_mapping.down,
    name: "20260506_phase0_user_person_mapping",
  },
  {
    up: migration_20260506_phase1_add_auth_fields_to_people.up,
    down: migration_20260506_phase1_add_auth_fields_to_people.down,
    name: "20260506_phase1_add_auth_fields_to_people",
  },
  {
    up: migration_20260506_phase2_migrate_user_data_to_people.up,
    down: migration_20260506_phase2_migrate_user_data_to_people.down,
    name: "20260506_phase2_migrate_user_data_to_people",
  },
  {
    up: migration_20260506_phase3_remap_fk_references.up,
    down: migration_20260506_phase3_remap_fk_references.down,
    name: "20260506_phase3_remap_fk_references",
  },
  {
    up: migration_20260506_phase4_archive_old_tables.up,
    down: migration_20260506_phase4_archive_old_tables.down,
    name: "20260506_phase4_archive_old_tables",
  },
  {
    up: migration_20260529_add_last_schedule_role.up,
    down: migration_20260529_add_last_schedule_role.down,
    name: "20260529_add_last_schedule_role",
  },
  {
    up: migration_20260601_link_orphan_scrim_stats_to_people.up,
    down: migration_20260601_link_orphan_scrim_stats_to_people.down,
    name: "20260601_link_orphan_scrim_stats_to_people",
  },
  {
    up: migration_20260605_add_pug_season_bot_enabled.up,
    down: migration_20260605_add_pug_season_bot_enabled.down,
    name: "20260605_add_pug_season_bot_enabled",
  },
  {
    up: migration_20260608_add_discord_clone_jobs.up,
    down: migration_20260608_add_discord_clone_jobs.down,
    name: "20260608_add_discord_clone_jobs",
  },
  {
    up: migration_20260609_add_discord_servers.up,
    down: migration_20260609_add_discord_servers.down,
    name: "20260609_add_discord_servers",
  },
  {
    up: migration_20260610_add_logging_settings.up,
    down: migration_20260610_add_logging_settings.down,
    name: "20260610_add_logging_settings",
  },
  {
    up: migration_20260610_add_discord_member_events.up,
    down: migration_20260610_add_discord_member_events.down,
    name: "20260610_add_discord_member_events",
  },
  {
    up: migration_20260611_add_discord_logged_messages.up,
    down: migration_20260611_add_discord_logged_messages.down,
    name: "20260611_add_discord_logged_messages",
  },
  {
    up: migration_20260702_add_next_week_release_day.up,
    down: migration_20260702_add_next_week_release_day.down,
    name: "20260702_add_next_week_release_day",
  },
  {
    up: migration_20260815_add_staff_roles_and_regions.up,
    down: migration_20260815_add_staff_roles_and_regions.down,
    name: "20260815_add_staff_roles_and_regions",
  },
  {
    up: migration_20260902_social_media_tasks_merge.up,
    down: migration_20260902_social_media_tasks_merge.down,
    name: "20260902_social_media_tasks_merge",
  },
  {
    up: migration_20260902_social_media_digest_records_daily_ping.up,
    down: migration_20260902_social_media_digest_records_daily_ping.down,
    name: "20260902_social_media_digest_records_daily_ping",
  },
  {
    up: migration_20260902_identity_foundation_fields.up,
    down: migration_20260902_identity_foundation_fields.down,
    name: "20260902_identity_foundation_fields",
  },
  {
    up: migration_20260902_identity_duplicate_report.up,
    down: migration_20260902_identity_duplicate_report.down,
    name: "20260902_identity_duplicate_report",
  },
  {
    up: migration_20260903_identity_discord_id_unique.up,
    down: migration_20260903_identity_discord_id_unique.down,
    name: "20260903_identity_discord_id_unique",
  },
  {
    up: migration_20260903_admin_page_views.up,
    down: migration_20260903_admin_page_views.down,
    name: "20260903_admin_page_views",
  },
  {
    up: migration_20260903_discord_servers_workboard_channels.up,
    down: migration_20260903_discord_servers_workboard_channels.down,
    name: "20260903_discord_servers_workboard_channels",
  },
  {
    up: migration_20260903_pug_sa_region.up,
    down: migration_20260903_pug_sa_region.down,
    name: "20260903_pug_sa_region",
  },
  {
    up: migration_20260903_faceit_intermediate_division.up,
    down: migration_20260903_faceit_intermediate_division.down,
    name: "20260903_faceit_intermediate_division",
  },
  {
    up: migration_20260904_production_schedule_post.up,
    down: migration_20260904_production_schedule_post.down,
    name: "20260904_production_schedule_post",
  },
  {
    up: migration_20260904_teams_faceit_withdrawn.up,
    down: migration_20260904_teams_faceit_withdrawn.down,
    name: "20260904_teams_faceit_withdrawn",
  },
  {
    up: migration_20260905_guides.up,
    down: migration_20260905_guides.down,
    name: "20260905_guides",
  },
  {
    up: migration_20260905_titles_schema.up,
    down: migration_20260905_titles_schema.down,
    name: "20260905_titles_schema",
  },
  {
    up: migration_20260905_titles_data.up,
    down: migration_20260905_titles_data.down,
    name: "20260905_titles_data",
  },
  {
    up: migration_20260906_titles_archive_staff_tables.up,
    down: migration_20260906_titles_archive_staff_tables.down,
    name: "20260906_titles_archive_staff_tables",
  },
  {
    up: migration_20260907_production_roles_multi.up,
    down: migration_20260907_production_roles_multi.down,
    name: "20260907_production_roles_multi",
  },
  {
    up: migration_20260907_production_roles_drop_columns.up,
    down: migration_20260907_production_roles_drop_columns.down,
    name: "20260907_production_roles_drop_columns",
  },
  {
    up: migration_20260908_availability_calendar_drift.up,
    down: migration_20260908_availability_calendar_drift.down,
    name: "20260908_availability_calendar_drift",
  },
  {
    up: migration_20260916_stream_announce.up,
    down: migration_20260916_stream_announce.down,
    name: "20260916_stream_announce",
  },
  {
    up: migration_20260917_discord_alt_ids.up,
    down: migration_20260917_discord_alt_ids.down,
    name: "20260917_discord_alt_ids",
  },
  {
    up: migration_20261001_placeholder_staff.up,
    down: migration_20261001_placeholder_staff.down,
    name: "20261001_placeholder_staff",
  },
  {
    up: migration_20261001_hero_role_damage.up,
    down: migration_20261001_hero_role_damage.down,
    name: "20261001_hero_role_damage",
  },
  {
    up: migration_20261010_people_reset_password_requested_at.up,
    down: migration_20261010_people_reset_password_requested_at.down,
    name: "20261010_people_reset_password_requested_at",
  },
  {
    up: broadcastAired.up,
    down: broadcastAired.down,
    name: "20261214_broadcast_airtime",
  },
  {
    up: faceitRankEnd.up,
    down: faceitRankEnd.down,
    name: "20261214_faceit_rank_end",
  },
  {
    up: scheduleWeek.up,
    down: scheduleWeek.down,
    name: "20261214_schedule_week",
  },
];
