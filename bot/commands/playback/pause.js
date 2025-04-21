const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const player = require("audioPlayer");

module.exports = {
	metadata: new SlashCommandBuilder().setName("pause").setDescription(`Pause audio playback.`),
	async execute(interaction) {
		let replyContent = `Playback paused. Use \`/resume\` to continue playback.`;
		if (!player.pause()) {
			replyContent = `Playback is already paused.`;
		}
		await interaction.reply({
			content: replyContent,
			flags: MessageFlags.Ephemeral
		});
	}
};
