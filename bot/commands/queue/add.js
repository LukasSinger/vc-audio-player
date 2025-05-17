const https = require("https");
const { spawn } = require("node:child_process");
const { ActionRowBuilder, ButtonBuilder, ButtonStyle, MessageFlags, SlashCommandBuilder } = require("discord.js");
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
				const query = interaction.options.getString("search").toLowerCase();
				let result = query;
				if (!ytdl.validateURL(query)) {
					result = await findBestMatch(interaction, response, query);
					if (!result || result === query) {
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

async function findBestMatch(interaction, response, query) {
	// Score five song results
	const songEntries = await yt.searchSongs(query);
	const scoredEntries = songEntries.slice(0, 5).map((entry) => scoreEntry(query, entry));
	scoredEntries.sort(sortScored);
	// Add five videos as well if the top result isn't a perfect match
	if (scoredEntries[0].score < query.split(" ").length) {
		const videoEntries = await yt.searchVideos(query);
		for (const entry of videoEntries.slice(0, 5).map((entry) => scoreEntry(query, entry))) {
			scoredEntries.push(entry);
		}
		scoredEntries.sort(sortScored);
	}
	// Try the five highest-ranked entries before giving up
	for (let i = 0; i < 5; i++) {
		if (!scoredEntries[i].url) continue;
		if (scoredEntries[i].score === query.split(" ").length) {
			interaction.editReply({ content: "Preparing audio...", components: [] });
			return `https://music.youtube.com/watch?v=${scoredEntries[i].url}`;
		} else {
			await interaction.editReply({
				content: `Add "${scoredEntries[i].title} — ${scoredEntries[i].artist}" to queue?`,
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
				selection.update({ content: "Preparing audio...", components: [] });
				return `https://music.youtube.com/watch?v=${scoredEntries[i].url}`;
			} else {
				await selection.update({ content: "Trying next match...", components: [] });
			}
		}
	}
}

function scoreEntry(query, entry) {
	if (!entry) return { title: null, artist: null, url: null, score: -1 };
	const title = escapeMarkdown(entry.name);
	const artist = escapeMarkdown(entry.artist.name.replace(" - Topic", ""));
	let score = 0;
	for (const t of query.split(" ")) {
		const term = t.toLowerCase();
		const titleMatch = title.toLowerCase().includes(term);
		const artistMatch = artist.toLowerCase().includes(term);
		if (titleMatch || artistMatch) score++;
	}
	console.log(title + score);
	return { title: title, artist: artist, url: entry.videoId, score: score };
}

function sortScored(a, b) {
	if (a.score > b.score) return -1;
	else if (a.score < b.score) return 1;
	else return 0;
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
