const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const player = require("audioPlayer");
const queue = require("audioQueue");

module.exports = {
	metadata: new SlashCommandBuilder().setName("clear").setDescription(`Clear the queue and end playback.`),
	async execute(interaction) {
		queue.clear();
		player.stop();
		await interaction.reply({ content: `Queue cleared.`, flags: MessageFlags.Ephemeral });
	}
};
