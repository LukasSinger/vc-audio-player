const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const player = require("audioPlayer");
const status = require("customStatus");
const queue = require("audioQueue");

module.exports = {
	metadata: new SlashCommandBuilder().setName("clear").setDescription(`Clear the queue and end playback.`),
	async execute(interaction) {
		queue.clear();
		player.stop();
		status.showEmpty();
		await interaction.reply({ content: `Queue cleared.`, flags: MessageFlags.Ephemeral });
	}
};
