const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const { getVoiceConnection } = require("@discordjs/voice");
const customStatus = require("customStatus");
const player = require("audioPlayer");

module.exports = {
	metadata: new SlashCommandBuilder().setName("pause").setDescription(`Pause audio playback.`),
	async execute(interaction) {
		let replyContent = `Playback paused. Use \`/resume\` to continue playback.`;
		if (!player.pause() || !getVoiceConnection(interaction.guildId)) {
			replyContent = `Playback is already paused.`;
		} else {
			customStatus.showPaused();
		}
		await interaction.reply({
			content: replyContent,
			flags: MessageFlags.Ephemeral
		});
	}
};
