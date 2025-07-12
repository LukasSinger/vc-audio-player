import { type ChatInputCommandInteraction, MessageFlags, SlashCommandBuilder } from "discord.js";

export default {
	metadata: new SlashCommandBuilder().setName("help").setDescription(`Shows an overview of the bot's functionality.`),
	async execute(interaction: ChatInputCommandInteraction) {
		await interaction.reply({
			content: `**Play audio in voice chat**\nUse the \`/add\` command to queue any YouTube video or file.\nThe bot will automatically start playback when members connect to a voice channel.`,
			flags: MessageFlags.Ephemeral
		});
	}
};
