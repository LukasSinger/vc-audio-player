import {
	type AutocompleteInteraction,
	type ChatInputCommandInteraction,
	type GuildMember,
	MessageFlags,
	SlashCommandBuilder
} from "discord.js";
import { escapeMarkdown } from "@discordjs/formatters";
import { getVoiceConnection } from "@discordjs/voice";
import ytMusic, { type AlbumDetailed, type PlaylistDetailed, type SongDetailed, type VideoDetailed } from "ytmusic-api";
import { Innertube, UniversalCache } from "youtubei.js";
import * as queue from "../../util/audioQueue.ts";
import * as customStatus from "../../util/customStatus.ts";
import { joinVoice } from "../../util/joinVoice.ts";
import { getFileMetadata, toString, type Item } from "../../util/metadata.ts";

const yt = new ytMusic();
let ytInitialized = false;
await initYt();

const innertube = await Innertube.create({ cache: new UniversalCache(false) });

export default {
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
	async autocomplete(interaction: AutocompleteInteraction) {
		await initYt();
		if (!ytInitialized) return; // need API for autocomplete to function

		const query = interaction.options.getString("search") || "";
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
				let videoId: string;
				if (el.videoId) videoId = "https://www.youtube.com/watch?v=" + el.videoId;
				return {
					name: toString({ title: displayName, artist: displayArtist }),
					value: videoId || el.albumId || el.playlistId
				};
			});
			await interaction.respond(results);
		}
	},
	async execute(interaction: ChatInputCommandInteraction) {
		// This relies on network requests, so give as much time as needed
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });
		const metadata: Item = {
			title: "",
			artist: "",
			duration: 0,
			format: null,
			gain: undefined
		};
		let hasValidData = false;
		switch (interaction.options.getSubcommand()) {
			case "youtube": {
				let path = interaction.options.getString("search") || "";
				try {
					// If the user force-entered a non-URL, resolve to the top result
					if (!(path.startsWith("http") || path.startsWith("youtube.com"))) {
						await initYt();
						if (!ytInitialized) throw new Error(); // need API to get a video ID
						path = "https://www.youtube.com/watch?v=" + (await getSearchResults(path))[0].videoId;
					}
					const videoId = URL.parse(path).searchParams.get("v");
					const data = await innertube.getBasicInfo(videoId);
					hasValidData = true;
					metadata.title = escapeMarkdown(data.basic_info.title) || metadata.title;
					metadata.artist = escapeMarkdown(data.basic_info.channel.name.replace(" - Topic", "")) || metadata.artist;
					metadata.duration = Number(data.basic_info.duration);
					queue.addVideo(metadata, videoId);
					interaction.editReply(`Added "${toString(metadata)}" to queue.`);
				} catch (err) {
					console.error(err);
				}
				break;
			}
			case "playlist": {
				try {
					await initYt();
					if (!ytInitialized) throw new Error(); // need API to get playlist items

					let path = interaction.options.getString("search") || "";
					const parsedPath = await parsePlaylistURL(path);
					let entries: (SongDetailed | VideoDetailed)[];
					try {
						entries = await getPlaylistContents(parsedPath);
					} catch (err) {
						if (err.cause === "albumPlaylist") {
							await interaction.editReply(err.message);
							return;
						}
						const firstEntry = (await getPlaylistResults(path))[0];
						path = firstEntry.type === "ALBUM" ? firstEntry.albumId : firstEntry.playlistId;
						entries = await getPlaylistContents(path);
					}
					for (const entry of entries) {
						queue.addVideo(
							{
								title: entry.name,
								artist: entry.artist.name.replace(" - Topic", ""),
								duration: entry.duration || 0,
								format: null,
								gain: undefined
							},
							entry.videoId
						);
					}
					const playlistInfo = await yt.getPlaylist(parsedPath);
					hasValidData = true;
					metadata.title = playlistInfo.name;
					metadata.artist = playlistInfo.artist.name;
					if (playlistInfo.artist.artistId === null) {
						interaction.editReply(`Added ${entries.length} items from "${toString(metadata)}" to queue.`);
					} else {
						interaction.editReply(`Added ${entries.length} items from "${toString(metadata)}" to queue.`);
					}
				} catch (err) {
					console.error(err);
				}
				break;
			}
			case "file": {
				const file = interaction.options.getAttachment("file", true);
				try {
					metadata.title = file.title || file.name;
					metadata.duration = file.duration;
					const fileMetadata = await getFileMetadata(file);
					if (fileMetadata) {
						metadata.title = fileMetadata.title || metadata.title;
						metadata.artist = fileMetadata.artist || metadata.artist;
						metadata.gain = fileMetadata.gain;
					}
					if (!file.contentType.startsWith("audio") && !file.contentType.startsWith("video")) {
						interaction.editReply(`"${file.title || file.name}" isn't in a supported file format.`);
						return;
					}
					hasValidData = true;
					queue.addFile(metadata, file?.url);
					interaction.editReply(`Added "${toString(metadata)}" to queue.`);
				} catch (err) {
					hasValidData = false;
					console.error(err);
				}
				break;
			}
			default: {
				await interaction.editReply(`Currently unsupported, sorry!`);
				return;
			}
		}
		if (hasValidData) {
			if (interaction.guildId && !getVoiceConnection(interaction.guildId)) {
				const member = interaction.member as GuildMember;
				const channel = member.voice.channel;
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

async function initYt() {
	if (ytInitialized) return;
	try {
		await yt.initialize();
		ytInitialized = true;
	} catch {
		console.error("Couldn't connect to YouTube Music API.");
	}
}

async function getSearchResults(query: string): Promise<(SongDetailed | VideoDetailed)[]> {
	const entries = await Promise.all([yt.searchSongs(query), yt.searchVideos(query)]);
	// Get the first 3 songs and the first 2 videos from the results
	return [...entries[0].slice(0, 3), ...entries[1].slice(0, 2)];
}

async function getPlaylistResults(query: string): Promise<(AlbumDetailed | PlaylistDetailed)[]> {
	const entries = await Promise.all([yt.searchAlbums(query), yt.searchPlaylists(query)]);
	// Get the first 3 albums and the first 2 playlists from the results
	return [...entries[0].slice(0, 3), ...entries[1].slice(0, 2)];
}

async function parsePlaylistURL(url: string) {
	if (!URL.canParse(url)) return url;
	const urlObj = new URL(url);
	return urlObj.searchParams.get("list") || "";
}

async function getPlaylistContents(path: string): Promise<SongDetailed[] | VideoDetailed[]> {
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
	} else return [];
}
