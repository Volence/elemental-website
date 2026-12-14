import { ActionRowBuilder, ButtonBuilder, ButtonStyle, ComponentType } from 'discord.js'
import type { ChatInputCommandInteraction } from 'discord.js'
import { getPayload } from 'payload'
import configPromise from '@payload-config'
import prisma from '@/lib/prisma'
import { leaveLobby } from '@/pug'

export async function handlePugLeave(interaction: ChatInputCommandInteraction): Promise<void> {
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

  const lobbyPlayer = await prisma.pugLobbyPlayer.findFirst({
    where: {
      userId,
      lobby: { status: { in: ['OPEN', 'READY', 'DRAFTING'] } },
    },
    include: { lobby: true },
  })

  if (!lobbyPlayer) {
    await interaction.editReply('❌ You are not currently in any active lobby.')
    return
  }

  const draft = lobbyPlayer.lobby.status === 'DRAFTING'
  if (draft) {
    const controls = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId('pug_leave_cancel').setLabel('Stay in draft').setStyle(ButtonStyle.Secondary),
      new ButtonBuilder().setCustomId('pug_leave_confirm').setLabel('Leave and cancel draft').setStyle(ButtonStyle.Danger),
    )
    await interaction.editReply({
      content: `Leaving PUG #${lobbyPlayer.lobby.lobbyNumber} now cancels the draft for everyone. The penalty is a temporary queue ban. Leave anyway?`,
      components: [controls],
    })
    const message = await interaction.fetchReply()
    const choice = await message.awaitMessageComponent({
      componentType: ComponentType.Button, time: 30_000,
      filter: button => button.user.id === interaction.user.id && button.customId.startsWith('pug_leave_'),
    }).catch(() => null)
    if (choice) await choice.deferUpdate()
    if (choice?.customId !== 'pug_leave_confirm') {
      await interaction.editReply({ content: 'No changes made. You did not leave the draft.', components: [] })
      return
    }
  }
  try {
    await leaveLobby(lobbyPlayer.lobbyId, userId, { confirmDraft: draft })
    await interaction.editReply({ content: `✅ Left PUG #${lobbyPlayer.lobby.lobbyNumber}.`, components: [] })
  } catch (err: any) {
    await interaction.editReply({ content: `❌ ${err.message}`, components: [] })
  }
}
