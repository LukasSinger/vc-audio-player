const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const customStatus = require("customStatus");
const player = require("audioPlayer");
const queue = require("audioQueue");

module.exports = {
	metadata: new SlashCommandBuilder().setName("skip").setDescription(`Skip the currently playing item.`),
	async execute(interaction) {
		let replyContent = `Skipped "${queue.toString(queue.getPlaying())}".`;
		if (!player.checkPlayable()) {
			replyContent = `Nothing to skip.`;
		} else {
			player.stop();
			customStatus.showLoading();
		}
		await interaction.reply({
			content: replyContent,
			flags: MessageFlags.Ephemeral
		});
	}
};
