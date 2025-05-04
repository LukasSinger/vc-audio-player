const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const { getVoiceConnection } = require("@discordjs/voice");
const queue = require("audioQueue");
const customStatus = require("customStatus");
const joinVoice = require("joinVoice");

module.exports = {
	metadata: new SlashCommandBuilder()
		.setName("add")
		.setDescription(`Add a YouTube video or upload a file to the queue.`)
		.addSubcommand((subcommand) =>
			subcommand
				.setName("youtube")
				.setDescription("Add a YouTube video to the queue.")
				.addStringOption((option) => option.setName("search").setDescription("Select from a YouTube search.").setRequired(true))
		)
		.addSubcommand((subcommand) =>
			subcommand
				.setName("file")
				.setDescription("Add a file from your device to the queue.")
				.addAttachmentOption((option) =>
					option
						.setName("file")
						.setDescription("Upload a file from your device. Size limit is 10MB, higher with Nitro.")
						.setRequired(true)
				)
		),
	async execute(interaction) {
		const path = interaction.options.getAttachment("file")?.url;
		if (path) {
			queue.add(path, async (resource) => {
				if (resource) {
					await interaction.reply({ content: `Added to queue.`, flags: MessageFlags.Ephemeral });
					if (!getVoiceConnection(interaction.guildId)) {
						const channel = interaction.member.voice.channel;
						if (channel) {
							joinVoice(channel);
						} else {
							customStatus.showWaiting();
						}
					}
				} else {
					await interaction.reply({ content: `An error occurred while adding the file.`, flags: MessageFlags.Ephemeral });
				}
			});
		} else {
			await interaction.reply({ content: `An error occurred while adding the file.`, flags: MessageFlags.Ephemeral });
		}
	}
};
