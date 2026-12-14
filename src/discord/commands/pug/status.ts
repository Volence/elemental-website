import { ACTIVE_LOBBY_STATUSES, blocksNewLobby } from '@/pug/lobbyBlocking'
import { roleLabel } from './roles'
import { EmbedBuilder, type ChatInputCommandInteraction } from 'discord.js'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import prisma from '@/lib/prisma'

export async function handlePugStatus(interaction: ChatInputCommandInteraction): Promise<void> {
  await interaction.deferReply({ ephemeral: true })

  const payload = await getPayload({ config: configPromise })
  const users = await payload.find({
    collection: 'people',
    where: { discordId: { equals: interaction.user.id } },
    overrideAccess: true,
    limit: 1,
  })

  if (!users.docs[0] || users.docs[0].isInactive || users.docs[0].mergedInto) {
    await interaction.editReply('❌ No active account linked to your Discord.')
    return
  }

  const userId = (users.docs[0] as any).id

  const memberships = await prisma.pugLobbyPlayer.findMany({
    where: { userId, lobby: { status: { in: [...ACTIVE_LOBBY_STATUSES] } } },
    include: { lobby: true }, orderBy: { lobbyId: 'desc' },
  })
  const lobbyPlayer = memberships.find(m => blocksNewLobby(m.lobby)) ?? memberships[0]

  if (!lobbyPlayer) {
    await interaction.editReply('You are not currently in any active lobby.')
    return
  }

  const lobby = lobbyPlayer.lobby
  const embed = new EmbedBuilder()
    .setTitle(`PUG #${lobby.lobbyNumber}`)
    .setDescription(`Status: **${lobby.status}**\n${lobby.tier === 'invite' ? 'Invite Tier' : 'Open Tier'}`)
    .addFields(
      { name: 'Your Role', value: lobbyPlayer.assignedRole ? roleLabel(lobbyPlayer.assignedRole) : lobbyPlayer.queuedRoles.map(roleLabel).join(', ') || 'TBD', inline: true },
      { name: 'Team', value: lobbyPlayer.team?.toString() ?? 'TBD', inline: true },
    )
    .setURL(`https://elmt.gg/pugs/lobby/${lobby.id}`)

  await interaction.editReply({ embeds: [embed] })
}
