const { URL } = require("node:url");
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
		.addSubcommand((subcommand) =>
			subcommand
				.setName("playlist")
				.setDescription("Add a YouTube playlist to the queue.")
				.addStringOption((option) =>
					option
						.setName("search")
						.setDescription("Start typing to view search results, or enter the URL of a YouTube playlist.")
						.setRequired(true)
						.setAutocomplete(true)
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
	async autocomplete(interaction) {
		const query = interaction.options.getString("search");
		if (query.length > 1) {
			let entries;
			switch (interaction.options.getSubcommand()) {
				case "youtube": {
					entries = await getSearchResults(query);
					break;
				}
				case "playlist": {
					entries = await getPlaylistResults(query);
					break;
				}
				default: {
					console.error("Unknown autocomplete interaction.");
				}
			}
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
					value: el.videoId || el.albumId || el.playlistId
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
		let data;
		switch (interaction.options.getSubcommand()) {
			case "youtube": {
				let path = interaction.options.getString("search");
				try {
					if (!ytdl.validateID(path)) {
						path = (await getSearchResults(path))[0].videoId;
					}
					data = await ytdl.getInfo(path);
					metadata.title = escapeMarkdown(data.videoDetails.title) || metadata.title;
					metadata.artist = escapeMarkdown(data.videoDetails.ownerChannelName.replace(" - Topic", "")) || metadata.artist;
					metadata.duration = data.videoDetails.lengthSeconds;
					queue.add("video", data, metadata);
					interaction.editReply(`Added "${metadata.title} — ${metadata.artist}" to queue.`);
				} catch (err) {
					console.error(err);
				}
				break;
			}
			case "playlist": {
				let path = interaction.options.getString("search");
				const parsedPath = await parsePlaylistURL(path);
				let entries;
				try {
					entries = await getPlaylistContents(parsedPath);
				} catch (err) {
					if (err.cause === "albumPlaylist") {
						await interaction.editReply(err.message);
						return;
					}
					path = (await getPlaylistResults(path))[0].albumId;
					entries = await getPlaylistContents(path);
				}
				for (const entry of entries) {
					queue.add("playlistVideo", entry.videoId, {
						title: entry.name,
						artist: entry.artist.name.replace(" - Topic", ""),
						duration: entry.duration
					});
				}
				const playlistInfo = await yt.getPlaylist(parsedPath);
				metadata.title = playlistInfo.name;
				metadata.artist = playlistInfo.artist.name;
				data = true;
				if (playlistInfo.artist.artistId === null) {
					interaction.editReply(`Added all items from "${metadata.title}" to queue.`);
				} else {
					interaction.editReply(`Added all items from "${metadata.title} — ${metadata.artist}" to queue.`);
				}
				break;
			}
			case "file": {
				const path = interaction.options.getAttachment("file")?.url;
				try {
					data = path;
					const output = await getMetadata(path);
					metadata.title = output.format.tags?.title || metadata.title;
					metadata.artist = output.format.tags?.artist || metadata.artist;
					metadata.duration = output.format.duration;
					queue.add("file", data, metadata);
					interaction.editReply(`Added "${metadata.title} — ${metadata.artist}" to queue.`);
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
		if (data) {
			if (!getVoiceConnection(interaction.guildId)) {
				const channel = interaction.member.voice.channel;
				if (channel) {
					customStatus.showLoading();
					joinVoice(channel);
				} else if (!queue.getPlaying()) {
					customStatus.showQueued();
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

async function getPlaylistResults(query) {
	const entries = await Promise.all([yt.searchAlbums(query), yt.searchPlaylists(query)]);
	// Get the first 3 albums and the first 2 playlists from the results
	return [...entries[0].slice(0, 3), ...entries[1].slice(0, 2)];
}

async function parsePlaylistURL(url) {
	if (!URL.canParse(url)) return url;
	const urlObj = new URL(url);
	return urlObj.searchParams.get("list");
}

async function getPlaylistContents(path) {
	if (path.length === 17) {
		// Album
		return (await yt.getAlbum(path)).songs;
	} else if (path.length === 34) {
		// Normal playlist
		return await yt.getPlaylistVideos(path);
	} else if (path.length === 41) {
		// Album playlist (unfortuately the API doesn't seem to support this)
		throw new Error(
			"Due to limitations imposed by YouTube, you can't add an official album by URL. Try one of the following:\n- Search for your album instead of pasting a URL\n- Find a community-generated version of the playlist\n- Create a public or unlisted playlist and add the album's contents",
			{ cause: "albumPlaylist" }
		);
	} else return;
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
