# Role walkthroughs

Use separate sessions with disposable local data. Keep Discord disconnected. Start each walkthrough at the dashboard or the team's schedule link, so it also checks whether someone can find the tool.

## Production handoff

1. Sign in as a caster on a phone. Open Production from the dashboard. Confirm the upcoming list excludes cancelled and archived matches and the sign-up button fits on screen.
2. Select a time, choose casting and a style, and sign up. Reload. Check the pending role, then remove it and verify the slot reopens. Sign up again.
3. In another session, open Production as a lead without staff-manager privileges. Check that Weekly View offers editing and that bulk creation and generation are absent.
4. Open Assignment. Find the caster by name in the correct slot and assign them to a match included in the broadcast schedule.
5. Reload as the caster. Open My shifts. Check the correct lobby, role and local start time. Verify that a different crew member with no assignment cannot see this shift in My shifts.
6. As the lead, select a single Eastern week in Schedule Builder. Compare the staff and public previews with the checked matches. Try the longest wait sort and the Due or never filter. Both previews should still include every checked match in that week. Stop before sending.
7. In Show day, mark a previous broadcast between two internal teams as aired. Check that both teams have an extra confirmation in Stream Tracker. Undo it and verify both counts go back. A past booking without confirmation should show as unverified if the team has no confirmed history.
8. As a normal player, check that Production and other teams' management shortcuts are absent.

The `production-signups.e2e.spec.ts` walkthrough uses the caster and lead accounts below, an internal team ID in `E2E_PRODUCTION_TEAM`, and `E2E_ADMIN_EMAIL` with `E2E_ADMIN_PASSWORD` (defaults to the shared password). It creates and removes two disposable matches in January 2035. Keep those weeks clear. With two active teams it also creates and removes two February 2024 matches to check broadcast confirmation and crew permissions. It checks simultaneous signups, changes to a slot, role editing, withdrawal, assignment, weekly filtering and the staff preview without posting.

## Team editor and roster

Use `tests/e2e/team-roster.e2e.spec.ts` on a local server with Discord disabled. Set `E2E_MANAGER`, `E2E_ROLE_PASSWORD`, `E2E_ADMIN_EMAIL`, `E2E_ADMIN_PASSWORD` and `E2E_ROSTER_PEOPLE`. Supply three distinct active People IDs separated by commas, each with a unique name at least two characters long. The test creates and removes disposable teams.

1. Create a team as staff, save a second edit and check its URL and default schedule blocks.
2. As a manager on mobile, move a starter to subs, promote a sub, pick a new player and role, reorder players and set a co-captain.
3. Save a bio and remembered schedule role in a separate session before saving the roster. Confirm both survive the roster save. Check the public player's role before and after another edit.
4. Try an older roster save. Confirm the manager keeps the draft and sees a conflict. Race two edits from the same version and confirm exactly one succeeds.

## Team scheduling

1. As a roster player, open the team's schedule. Pick a time as available, then tap it again for maybe. Save and reload. Check the date, time, and vote. A player without management access should have no Build tab.
2. As the team manager, open the same week. Check the player's vote on the correct block. Change the lineup, save, and reload. Review the saved days and any custom block times.
3. In admin, open Teams. Check that each row opens an editable team. Check roster roles against the public team card. Under Scrim Analytics, look for the team name.
4. Open Schedules and generate a week on a blank manual schedule. Select a day. With the generic preset, put different players in both DPS and both Support seats. Change a block's time, disable the day, and enable it again. Verify the time and each player, save and reload.
5. Confirm that unsaved changes are clearly marked. Do not send a Discord reminder from the test server.
6. Check the calendar around the start of a month. The first partial row should expand to the Monday of that week, even if it falls in the previous month.
7. With two manager sessions on the same week, save a lineup in one and try saving the older copy in the other. Confirm the second save is blocked. Repeat with a new player vote during editing and check the manager can review it without losing edits.
8. With a player assigned from the public builder, open the same block in admin. The selected player should be in the list even if their vote uses a Discord ID. A teammate who booked an absence should be excluded from volunteers.

## Repeatable checks

The browser cases are in `tests/e2e/role-flows.e2e.spec.ts`. They run on localhost or 127.0.0.1. Set `E2E_BASE_URL`, `E2E_ROLE_PASSWORD` and the test account emails in `E2E_CASTER`, `E2E_LEAD`, `E2E_MANAGER` and `E2E_PLAYER`. The accounts share the test password. Use a dedicated test database.

- `E2E_SIGNUP_MATCH` and `E2E_CANCELLED_MATCH` are distinct future match titles. Leave the caster unassigned and unsigned for the first slot.
- `E2E_TEAM_NAME` and `E2E_TEAM_SLUG` identify the manager's single team. Give it a seven-day availability calendar with at least one empty slot for the player.
- `E2E_GENERIC_SCHEDULE` is the ID of a saved generic schedule with only Monday enabled and two distinct DPS players.

For `npm run test:e2e -- --workers=1 team-scheduling`, provide `E2E_SCHEDULE_ADMIN` with permission to create and delete a test calendar, plus `E2E_SCHEDULE_PLAYERS` with at least three comma-separated roster emails. They share `E2E_ROLE_PASSWORD`. Use a team with the standard Tank role and two active weeks to cover the week switch. These tests create a temporary calendar and absence and remove both after the check.

Run `npm run test:e2e -- --workers=1 role-flows` with the local server running. The sign-up case saves and removes test availability. Discord message recovery uses a simulated channel in `tests/int/schedule-message-sync.int.spec.ts`.

## Graphics and Social

1. Sign in as a Social member. Open Social Media, then Workboard. Use **Request from** to request a match graphic from Graphics. Enter a deadline and assign a designer.
2. As the designer, open the request from Graphics, attach the finished file, mark it complete and save.
3. Back in Social, click Refresh and expand Outgoing Requests. Check the completed status and attachment. Follow the completion link to the Social board directly and verify the same request opens.
4. Choose **Plan social post**. Review the title and attachments, remove any reference files that should stay private, and choose a platform and date. Save the new task. Check the designer is still assigned only to the original request. This workflow creates a planning task and leaves publishing to the Social team.
5. Open the content calendar. Move a timed post to a different day and reload. The local time should stay the same. Check that a date-only post due Sunday stays on Sunday on the organization calendar.

## Events and attendees

1. Create a calendar event as Events staff with Discord publishing off. This keeps it off Discord. Signed-in users can still see it on the calendar.
2. Move the start time and save. As a player, open the event from the calendar and check both times and the timezone. Delete the test event as Events staff and check the player calendar again.
3. With Discord disconnected, enable calendar publishing on a dated Events task. Give the linked event an end time and disable Discord in the event editor. Move the task to another day. Check that its duration and Discord preference survived.
4. To withdraw the event while keeping the task, turn off calendar publishing on the task and save. Archiving a finished task leaves its event intact. Deleting the linked task also deletes its managed event.

## Coach and analytics

1. As a coach with one team and no external upload permission, open Scrim Analytics and Upload. Verify only the assigned team is selected.
2. Preview a log with the coach's team on the second side. Pick a person on the first side, then switch sides. Check that the opponent name changes and the old mapping clears.
3. Link the correct alias. Upload and follow the review link to the map. Verify the date and compare per-hero healing against the original events. The synthetic log in the browser test has 75 Juno healing and 125 Doctrine healing.
4. For an internal scrim, a staff member with both teams can also check search in the second team's player picker. Confirm each alias goes to the intended roster.

## Captain and substitute

1. Have a starter and a substitute mark the same time available. Have the substitute mark the next day as maybe. Save a lineup with the starter.
2. As the starter, add an absence covering only the first day. Reload Build as the captain. Check the saved starter is flagged and the slot menu shows the substitute as available.
3. Remove the absent starter, choose the substitute, save and reload. Check the saved name, the absence warning and the next day's tentative status. Cancel the absence and verify the original availability returns.

## Disposable department tests

Run `npm run test:e2e -- --workers=1 department-flows` only against the isolated server above. Set `E2E_DEPARTMENT_FIXTURES=1`, the login emails `E2E_SOCIAL`, `E2E_GRAPHICS`, `E2E_EVENTS`, `E2E_PLAYER` and `E2E_COACH`, and the shared `E2E_ROLE_PASSWORD`. Set `E2E_DESIGNER_NAME` to the designer's display name, `E2E_TEAM_NAME` to the coach's only assigned team and `E2E_ROSTER_NAME` to one of its players. Leave the test aliases NewAlias and Opponent unmapped initially. The tests create tasks, a media upload, calendar records and synthetic scrims. Use disposable storage with Discord disabled. The captain walkthrough is manual, with its suggestion rules also covered by integration tests.
