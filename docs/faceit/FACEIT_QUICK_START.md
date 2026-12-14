# FACEIT setup and sync

## Select a league

Open **Competition → FaceIt** and check the season, region, division and conference. The [season rollover](FACEIT_SEASON_TRANSITION_GUIDE.md) can create templates and match teams to their registrations. Review the proposed moves before applying them.

For a manual template, paste the standings URL with the stage and conference selected. If the helper finds multiple championships, open the correct conference on FACEIT and copy that link. A tournament template is unnecessary for league fixtures.

## Connect a team

1. In **Teams**, open the team’s FACEIT settings and enable tracking.
2. Paste the team profile link into the team ID helper. Select the active league and save.
3. Click **Sync from FaceIt Now**. Check the timestamp, record and upcoming opponents. A repeat sync with unchanged fixtures should report zero matches created or updated.

Switching leagues retires the previous active season. Clearing the league removes the active selection. To return to a finalized season, restore it from the league admin first.

## Review sync problems

- **Some teams failed.** Check the named teams in the bulk results. Confirm the saved team ID, stage and championship, then retry those rows. A registration lookup failure leaves registration status unknown.
- **Fixtures synced but standings are unavailable.** Fixtures can appear before standings. The previous record and timestamp stay in place until FACEIT returns standings for that team.
- **A manually entered match appears twice.** Check its FACEIT room ID before syncing. Start time alone cannot reliably identify a match.
- **A match moved.** Check production coverage again. A scheduled time change of at least one minute clears staffing on the moved match and triggers notifications after the save.
- **Finalization stopped.** Check the championship and match history. An empty or incomplete archive blocks finalization for that league. Other leagues may already have finalized. Resolve the reported errors and retry before moving teams.

The scheduled full sync checks both regular seasons and playoffs. The public team page shows completed results separately from scheduled games. Use **Hide historical data** on a season to omit it from public history.
