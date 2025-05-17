const https = require("https");
const { spawn } = require("node:child_process");
const { MessageFlags, SlashCommandBuilder } = require("discord.js");
const { escapeMarkdown } = require("@discordjs/formatters");
const { getVoiceConnection } = require("@discordjs/voice");
const ytMusic = require("ytmusic-api");
const ytdl = require("@distube/ytdl-core");
const queue = require("audioQueue");
const customStatus = require("customStatus");
const joinVoice = require("joinVoice");

const yt = new ytMusic();
yt.initialize();

module.exports = {
	metadata: new SlashCommandBuilder()
		.setName("add")
		.setDescription(`Add a YouTube video or upload a file to the queue.`)
		.addSubcommand((subcommand) =>
			subcommand
				.setName("youtube")
				.setDescription("Add a video from YouTube to the queue.")
				.addStringOption((option) =>
					option
						.setName("search")
						.setDescription("Start typing to view search results, or enter the URL of a YouTube video.")
						.setRequired(true)
						.setAutocomplete(true)
				)
		)
		// .addSubcommand((subcommand) =>
		// 	subcommand
		// 		.setName("playlist")
		// 		.setDescription("Add a YouTube playlist to the queue.")
		// 		.addStringOption((option) =>
		// 			option.setName("link").setDescription("Enter the URL of a YouTube playlist.").setRequired(true)
		// 		)
		// )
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
	async autocomplete(interaction) {
		const query = interaction.options.getString("search");
		if (query.length > 1) {
			const entries = await getSearchResults(query);
			const results = entries.map((el) => {
				const displayArtist = el.artist.name.replace(" - Topic", "");
				let displayName = el.name;
				// Make space for separator and channel name
				if (displayName.length > 100 - 3 - displayArtist.length) {
					// Also make space for ellipsis
					displayName = displayName.slice(0, 100 - 3 - 3 - displayArtist.length) + "...";
				}
				return {
					name: `${displayName} — ${displayArtist}`,
					value: el.videoId
				};
			});
			await interaction.respond(results);
		}
	},
	async execute(interaction) {
		// This relies on network requests, so give as much time as needed
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		let metadata = {
			title: "Unknown",
			artist: "Unknown",
			duration: 0,
			format: null
		};
		let stream;
		switch (interaction.options.getSubcommand()) {
			case "youtube": {
				let path = interaction.options.getString("search");
				try {
					if (!ytdl.validateID(path)) {
						path = (await getSearchResults(path))[0].videoId;
					}
					const output = await ytdl.getInfo(path);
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
			await interaction.editReply(`Added "${metadata.title} — ${metadata.artist}" to queue.`);
			if (!getVoiceConnection(interaction.guildId)) {
				const channel = interaction.member.voice.channel;
				if (channel) {
					joinVoice(channel);
				} else {
					customStatus.showWaiting();
				}
			}
		} else {
			await interaction.editReply(`The queue wasn't modified due to an error.`);
		}
	}
};

async function getSearchResults(query) {
	const entries = await Promise.all([yt.searchSongs(query), yt.searchVideos(query)]);
	// Get the first 3 songs and the first 2 videos from the results
	return [...entries[0].slice(0, 3), ...entries[1].slice(0, 2)];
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
