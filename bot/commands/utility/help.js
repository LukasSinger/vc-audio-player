const { MessageFlags, SlashCommandBuilder } = require("discord.js");

module.exports = {
	metadata: new SlashCommandBuilder().setName("help").setDescription(`Shows an overview of the bot's functionality.`),
	async execute(interaction) {
		await interaction.reply({
			content: `**Play audio in voice chat**\nUse the \`/add\` command to queue any YouTube video, file, or URL.\nThe bot will automatically start playback when members connect to a voice channel.`,
			flags: MessageFlags.Ephemeral
		});
	}
};
