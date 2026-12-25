import {
    SlashCommandBuilder,
    PermissionFlagsBits,
    ChannelType,
    MessageFlags,
} from 'discord.js';
import { createEmbed, successEmbed } from '../../utils/embeds.js';
import { logEvent } from '../../utils/moderation.js';
import { logger } from '../../utils/logger.js';
import { InteractionHelper } from '../../utils/interactionHelper.js';
import { replyUserError, ErrorTypes } from '../../utils/errorHandler.js';
import { sanitizeInput } from '../../utils/validation.js';

const TEXT_CHANNEL_TYPES = [
    ChannelType.GuildText,
    ChannelType.GuildAnnouncement,
];

export default {
    data: new SlashCommandBuilder()
        .setName('announce')
        .setDescription('Post an announcement as the bot (Manage Server required)')
        .addStringOption((option) =>
            option
                .setName('message')
                .setDescription('The announcement text')
                .setRequired(true)
                .setMaxLength(4000),
        )
        .addChannelOption((option) =>
            option
                .setName('channel')
                .setDescription('Channel to announce in (defaults to the current channel)')
                .addChannelTypes(...TEXT_CHANNEL_TYPES)
                .setRequired(false),
        )
        .addStringOption((option) =>
            option
                .setName('title')
                .setDescription('Heading of the announcement')
                .setRequired(false)
                .setMaxLength(200),
        )
        .addRoleOption((option) =>
            option
                .setName('ping')
                .setDescription('Role to ping (choose @everyone to ping everyone)')
                .setRequired(false),
        )
        .setDefaultMemberPermissions(PermissionFlagsBits.ManageGuild)
        .setDMPermission(false),
    category: 'moderation',
    abuseProtection: { maxAttempts: 5, windowMs: 60_000 },

    async execute(interaction, _config, client) {
        const deferSuccess = await InteractionHelper.safeDefer(interaction, {
            flags: MessageFlags.Ephemeral,
        });
        if (!deferSuccess) {
            logger.warn('Announce interaction defer failed', {
                userId: interaction.user.id,
                guildId: interaction.guildId,
                commandName: 'announce',
            });
            return;
        }

        const message = sanitizeInput(interaction.options.getString('message'), 4000);
        if (!message) {
            return replyUserError(interaction, {
                type: ErrorTypes.VALIDATION,
                message: 'Announcement cannot be empty.',
            });
        }

        const channel = interaction.options.getChannel('channel') ?? interaction.channel;
        if (!channel || !TEXT_CHANNEL_TYPES.includes(channel.type)) {
            return replyUserError(interaction, {
                type: ErrorTypes.VALIDATION,
                message: 'Choose a text channel or run this command in one.',
            });
        }

        const required = [
            PermissionFlagsBits.ViewChannel,
            PermissionFlagsBits.SendMessages,
        ];
        const memberPermissions = channel.permissionsFor(interaction.member);
        const botPermissions = channel.permissionsFor(interaction.guild.members.me);

        if (!memberPermissions?.has(required)) {
            return replyUserError(interaction, {
                type: ErrorTypes.PERMISSION,
                message: `You do not have permission to send messages in ${channel}.`,
            });
        }

        if (!botPermissions?.has([...required, PermissionFlagsBits.EmbedLinks])) {
            return replyUserError(interaction, {
                type: ErrorTypes.PERMISSION,
                message: `I need View Channel, Send Messages and Embed Links in ${channel}.`,
            });
        }

        const role = interaction.options.getRole('ping');
        const isEveryone = role?.id === interaction.guild.id;

        // Pinging must not let anyone notify people Discord wouldn't let them notify.
        if (role && (isEveryone || !role.mentionable)) {
            const canMention = PermissionFlagsBits.MentionEveryone;
            if (!memberPermissions.has(canMention) || !botPermissions.has(canMention)) {
                return replyUserError(interaction, {
                    type: ErrorTypes.PERMISSION,
                    message: `You and I both need the "Mention @everyone, @here and All Roles" permission in ${channel} to ping that role.`,
                });
            }
        }

        const title = sanitizeInput(interaction.options.getString('title') ?? '', 200);
        const sentMessage = await channel.send({
            content: role ? (isEveryone ? '@everyone' : `<@&${role.id}>`) : undefined,
            embeds: [createEmbed({ title: title || '📢 Announcement', description: message })],
            allowedMentions: isEveryone
                ? { parse: ['everyone'] }
                : { parse: [], roles: role ? [role.id] : [] },
        });

        await logEvent({
            client,
            guild: interaction.guild,
            event: {
                action: 'Announcement Sent',
                target: `${channel} (${channel.id})`,
                executor: `${interaction.user.tag} (${interaction.user.id})`,
                reason: message.length > 200
                    ? `${message.slice(0, 197)}...`
                    : message,
                metadata: {
                    channelId: channel.id,
                    messageId: sentMessage.id,
                    moderatorId: interaction.user.id,
                },
            },
        });

        await InteractionHelper.safeEditReply(interaction, {
            embeds: [
                successEmbed(
                    'Announcement Sent',
                    `Posted in ${channel}. [Jump to message](${sentMessage.url})`,
                ),
            ],
            flags: MessageFlags.Ephemeral,
        });
    },
};
