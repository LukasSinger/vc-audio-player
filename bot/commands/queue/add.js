const https = require("https");
const { spawn } = require("node:child_process");
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, SlashCommandBuilder } = require("discord.js");
const { escapeMarkdown } = require("@discordjs/formatters");
const { getVoiceConnection } = require("@discordjs/voice");
const yt = require("youtube-dl-exec");
const ytdl = require("@distube/ytdl-core");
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
				.setDescription("Add a video from YouTube to the queue.")
				.addStringOption((option) =>
					option.setName("search").setDescription("Enter a search query or the URL of a YouTube video.").setRequired(true)
				)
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
		// This relies on network requests, so give as much time as needed
		const response = await interaction.deferReply({ flags: MessageFlags.Ephemeral, withResponse: true });
		let metadata = {
			title: "Unknown",
			artist: "Unknown",
			duration: 0,
			format: null
		};
		let stream;
		switch (interaction.options.getSubcommand()) {
			case "youtube": {
				// Search from provided query
				const query = interaction.options.getString("search").toLowerCase().replace(" ", "+");
				let result = query;
				if (!ytdl.validateURL(query)) {
					// Try a max of five videos before giving up
					for (let i = 0; i < 5; i++) {
						const { entries } = await yt(`https://music.youtube.com/search?q=${query}`, {
							dumpSingleJson: true,
							extractorArgs:
								"youtube:skip=hls,dash,translated_subs;player_client=ios;player_skip=configs,webpage,js,initial_data",
							extractorArgs: "youtubetab:skip=webpage", // eslint-disable-line
							flatPlaylist: true,
							ignoreErrors: true,
							lazyPlaylist: true,
							noCheckCertificates: true,
							noCheckFormats: true,
							playlistItems: `${i + 1}:${i + 1}`,
							preferInsecure: true,
							quiet: true,
							skipDownload: true,
							sleepRequests: 0
						});
						let metadata;
						try {
							metadata = await ytdl.getBasicInfo(entries[0].url);
						} catch (err) {
							console.error(err);
						}
						if (!metadata) continue;
						const channel = escapeMarkdown(metadata.videoDetails.author.name.replace(" - Topic", ""));
						const title = escapeMarkdown(entries[0].title);
						if (doesMetadataMatchQuery(query, title, channel)) {
							result = entries[0].url;
							await interaction.editReply({ content: "Retrieving audio...", components: [] });
							break;
						} else {
							await interaction.editReply({
								content: `Add "${title} — ${channel}" to queue?`,
								components: [
									new ActionRowBuilder().addComponents(
										new ButtonBuilder().setCustomId("confirm").setLabel("Yes").setStyle(ButtonStyle.Primary),
										new ButtonBuilder().setCustomId("next").setLabel("Try next").setStyle(ButtonStyle.Secondary)
									)
								]
							});
							let selection;
							try {
								selection = await response.resource.message.awaitMessageComponent({
									time: 60000
								});
							} catch (err) {
								await interaction.editReply({
									content: `Timed out. Please try searching again.`,
									components: []
								});
								return;
							}
							if (selection?.customId === "confirm") {
								result = entries[0].url;
								await selection.update({ content: "Retrieving audio...", components: [] });
								break;
							} else {
								await selection.update({ content: "Trying next match...", components: [] });
							}
						}
					}
					if (result === query) {
						await interaction.editReply({
							content: `Giving up -- try modifying your search to be more specific.`,
							components: []
						});
						return;
					}
				}
				// Once video is confirmed, start retrieval
				try {
					const output = await ytdl.getInfo(result);
					metadata.title = escapeMarkdown(output.videoDetails.title) || metadata.title;
					metadata.artist = escapeMarkdown(output.videoDetails.ownerChannelName.replace(" - Topic", "")) || metadata.artist;
					metadata.duration = output.videoDetails.lengthSeconds;
					stream = ytdl.downloadFromInfo(output, { filter: "audioonly" });
				} catch (err) {
					console.error(err);
				}
				break;
			}
			case "file": {
				const path = interaction.options.getAttachment("file")?.url;
				try {
					const output = await getMetadata(path);
					metadata.title = output.format.tags?.title || metadata.title;
					metadata.artist = output.format.tags?.artist || metadata.artist;
					metadata.duration = output.format.duration;
					stream = await new Promise((resolve) => {
						https.get(path, async (res) => {
							resolve(res);
						});
					});
				} catch (err) {
					console.error(err);
				}
				break;
			}
			default: {
				await interaction.editReply(`Currently unsupported, sorry!`);
				return;
			}
		}
		if (stream) {
			queue.add(stream, metadata);
			await interaction.editReply({ content: `Added "${metadata.title} — ${metadata.artist}" to queue.`, components: [] });
			if (!getVoiceConnection(interaction.guildId)) {
				const channel = interaction.member.voice.channel;
				if (channel) {
					joinVoice(channel);
				} else {
					customStatus.showWaiting();
				}
			}
		} else {
			await interaction.editReply({ content: `The queue wasn't modified due to an error.`, components: [] });
		}
	}
};

function doesMetadataMatchQuery(query, title, channel) {
	for (const t of query.split("+")) {
		const term = t.toLowerCase();
		const titleMatch = title.toLowerCase().includes(term);
		const channelMatch = channel.toLowerCase().includes(term);
		if (!titleMatch && !channelMatch) return false;
	}
	return true;
}

async function getMetadata(path) {
	return new Promise((resolve) => {
		let metadata = "";
		const ffprobe = spawn("ffprobe", ["-v", "quiet", "-print_format", "json", "-show_format", path]);
		ffprobe.stdout.on("data", (data) => {
			metadata += data;
		});
		ffprobe.stderr.on("data", (data) => {
			console.error(`${data}`);
		});
		ffprobe.on("close", () => {
			resolve(JSON.parse(metadata));
		});
	});
}
