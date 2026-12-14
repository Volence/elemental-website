import {
  type ChatInputCommandInteraction,
  ActionRowBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  ComponentType,
} from 'discord.js'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import prisma from '@/lib/prisma'
import { joinLobby, createOpenLobby, getActiveBan, findActiveLobbyForUser, blocksNewLobby } from '@/pug'

import { OPEN_ROLES, roleLabel } from './roles'

export async function handlePugQueue(interaction: ChatInputCommandInteraction): Promise<void> {
  await interaction.deferReply({ ephemeral: true })

  const region = interaction.options.getString('region', true)

  const payload = await getPayload({ config: configPromise })
  const discordId = interaction.user.id
  const users = await payload.find({
    collection: 'people',
    where: { discordId: { equals: discordId } },
    overrideAccess: true,
    limit: 1,
  })

  if (!users.docs[0] || users.docs[0].isInactive || users.docs[0].mergedInto) {
    await interaction.editReply('❌ No active website account linked to your Discord. Log in at elmt.gg and link your Discord.')
    return
  }

  const user = users.docs[0] as any

  if (!user.pugTiers?.includes('open')) {
    await interaction.editReply('❌ You are not registered for open-tier PUGs. Register at elmt.gg/pugs/register')
    return
  }

  if (!user.pugBattleTag?.includes('#')) {
    await interaction.editReply('Add your Battle.net BattleTag on the website before joining a lobby.')
    return
  }

  const ban = await getActiveBan(user.id)
  if (ban) {
    await interaction.editReply(`⛔ You are banned until <t:${Math.floor(ban.bannedUntil.getTime() / 1000)}:F>.\nReason: ${ban.reason}`)
    return
  }

  const roleMenu = new StringSelectMenuBuilder()
    .setCustomId('pug_role_select')
    .setPlaceholder('Select your roles (can pick multiple)')
    .setMinValues(1)
    .setMaxValues(5)
    .addOptions(OPEN_ROLES.map((r) =>
      new StringSelectMenuOptionBuilder().setLabel(r.label).setValue(r.value)
    ))

  const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(roleMenu)
  await interaction.editReply({ content: 'Select the roles you can play:', components: [row] })

  const response = await interaction.fetchReply()
  const selected = await response.awaitMessageComponent({
    componentType: ComponentType.StringSelect,
    filter: choice => choice.user.id === interaction.user.id && choice.customId === 'pug_role_select',
    time: 30_000,
  }).catch(() => null)
  if (!selected) {
    await interaction.editReply({ content: 'Role selection timed out. Run /pug queue to try again.', components: [] })
    return
  }
  await selected.deferUpdate()
  const selectedRoles = selected.values
  try {
    const activeSeason = await payload.find({
      collection: 'pug-seasons',
      where: { and: [{ tier: { equals: 'open' } }, { active: { equals: true } }] },
      overrideAccess: true,
      limit: 1,
    })
    const season = activeSeason.docs[0] as any
    if (!season) {
      await interaction.editReply({ content: '❌ No active open-tier season. Check back later.', components: [] })
      return
    }

    const candidates = await prisma.pugLobby.findMany({
      where: { tier: 'open', status: 'OPEN', payloadSeasonId: season.id, region },
      orderBy: [{ players: { _count: 'desc' } }, { createdAt: 'asc' }],
    })
    let lobby
    for (const candidate of candidates) {
      try {
        await joinLobby(candidate.id, user.id, selectedRoles)
        lobby = candidate
        break
      } catch (error) {
        if (!(error instanceof Error) || !/role slots are full|not accepting players/.test(error.message)) throw error
      }
    }

    if (!lobby) {
      // A player still in an active lobby cannot join whatever we make, so making it
      // would just leave an empty lobby behind on every attempt.
      const activeLobby = await findActiveLobbyForUser(user.id)
      if (blocksNewLobby(activeLobby)) {
        await interaction.editReply({
          content: `❌ You are still in PUG #${activeLobby!.lobbyNumber}. Finish or leave it before queuing again.`,
          components: [],
        })
        return
      }
      lobby = await createOpenLobby(user.id, season.id, region)
      await joinLobby(lobby.id, user.id, selectedRoles)
    }
    await interaction.editReply({
      content: `✅ Queued for PUG #${lobby.lobbyNumber} as **${selectedRoles.map(roleLabel).join(', ')}**.\nView lobby: https://elmt.gg/pugs/lobby/${lobby.id}`,
      components: [],
    })
  } catch (error) {
    console.error('[pug queue] Could not join lobby', error)
    await interaction.editReply({
      content: 'Could not finish queuing. Check /pug status before trying again.', components: [],
    })
  }
}
