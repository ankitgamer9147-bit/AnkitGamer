import { SlashCommandBuilder } from 'discord.js';
import { createEmbed } from '../../utils/embeds.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';

// Boosts needed to reach server levels 1, 2 and 3.
const LEVEL_BOOSTS = [2, 7, 14];
const MAX_LISTED = 20;

export default {
    data: new SlashCommandBuilder()
        .setName('boost')
        .setDescription("Show this server's boost level and boosters")
        .setDMPermission(false),

    async execute(interaction) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction);
        if (!deferSuccess) {
            logger.warn('Boost interaction defer failed', {
                userId: interaction.user.id,
                guildId: interaction.guildId,
                commandName: 'boost'
            });
            return;
        }

        const guild = interaction.guild;
        const boosts = guild.premiumSubscriptionCount ?? 0;
        const nextIndex = LEVEL_BOOSTS.findIndex((needed, index) => index >= guild.premiumTier && boosts < needed);
        const nextLevel = nextIndex === -1
            ? (guild.premiumTier >= 3 ? 'Max level reached' : 'Updating')
            : `${LEVEL_BOOSTS[nextIndex] - boosts} more for Level ${nextIndex + 1}`;

        let members = guild.members.cache;
        try {
            members = await guild.members.fetch();
        } catch (error) {
            logger.warn('Boost command could not fetch all members, using cache', {
                guildId: guild.id,
                error: error.message
            });
        }

        const boosters = [...members.filter((member) => member.premiumSinceTimestamp).values()]
            .sort((a, b) => a.premiumSinceTimestamp - b.premiumSinceTimestamp);

        const lines = boosters
            .slice(0, MAX_LISTED)
            .map((member) => `<@${member.id}> since <t:${Math.floor(member.premiumSinceTimestamp / 1000)}:R>`);
        if (boosters.length > MAX_LISTED) {
            lines.push(`and ${boosters.length - MAX_LISTED} more`);
        }

        const embed = createEmbed({
            title: `Server Boosts: ${guild.name}`,
            description: 'To boost, click the server name and choose "Server Boost". Boosts come from Discord Nitro or a purchased boost.'
        }).addFields(
            { name: 'Level', value: `${guild.premiumTier}`, inline: true },
            { name: 'Boosts', value: `${boosts}`, inline: true },
            { name: 'Next Level', value: nextLevel, inline: true },
            { name: `Boosters (${boosters.length})`, value: lines.join('\n') || 'No boosters yet' },
        );

        await InteractionHelper.safeEditReply(interaction, { embeds: [embed] });
    },
};
