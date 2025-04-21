const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const player = require("audioPlayer");

module.exports = {
	metadata: new SlashCommandBuilder().setName("resume").setDescription(`Resume audio playback.`),
	async execute(interaction) {
		let replyContent = `Playback resumed.`;
		if (!player.unpause()) {
			replyContent = `Playback is already unpaused.`;
		}
		await interaction.reply({
			content: replyContent,
			flags: MessageFlags.Ephemeral
		});
	}
};
