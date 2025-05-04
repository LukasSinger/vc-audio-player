const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const { getVoiceConnection } = require("@discordjs/voice");
const customStatus = require("customStatus");
const player = require("audioPlayer");

module.exports = {
	metadata: new SlashCommandBuilder().setName("resume").setDescription(`Resume audio playback.`),
	async execute(interaction) {
		let replyContent = `Playback resumed.`;
		if (!getVoiceConnection(interaction.guildId)) {
			replyContent = `Join a voice channel to resume playback.`;
		} else if (!player.unpause()) {
			replyContent = `Playback is already unpaused.`;
		} else {
			customStatus.showPlaying();
		}
		await interaction.reply({
			content: replyContent,
			flags: MessageFlags.Ephemeral
		});
	}
};
