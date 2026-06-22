import {
	type AutocompleteInteraction,
	type ChatInputCommandInteraction,
	type GuildMember,
	MessageFlags,
	SlashCommandBuilder
} from "discord.js";
import { escapeMarkdown } from "@discordjs/formatters";
import { Innertube, UniversalCache, YTNodes } from "youtubei.js";
import * as config from "config";
import * as queue from "../../util/audioQueue.ts";
import * as customStatus from "../../util/customStatus.ts";
import { joinVoice } from "../../util/joinVoice.ts";
import { getFileMetadata, toString, type Item } from "../../util/metadata.ts";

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
		const query = interaction.options.getString("search") || "";
		if (query.length > 1) {
			let entries: YTNodes.MusicResponsiveListItem[];
			let isPlaylist = false;
			switch (interaction.options.getSubcommand()) {
				case "youtube": {
					entries = await getSearchResults(query);
					break;
				}
				case "playlist": {
					entries = await getPlaylistResults(query);
					isPlaylist = true;
					break;
				}
				default: {
					console.error("Unknown autocomplete interaction.");
					return;
				}
			}
			const results = entries.map((el) => {
				const displayArtist = printArtists(el);
				let displayName = el.title;
				// Make space for separator and channel name
				if (displayName.length > 100 - 3 - displayArtist.length) {
					// Also make space for ellipsis
					displayName = displayName.slice(0, 100 - 3 - 3 - displayArtist.length) + "...";
				}
				let videoId: string;
				if (!isPlaylist) videoId = "https://www.youtube.com/watch?v=" + el.id;
				return {
					name: toString({ title: displayName, artist: displayArtist }),
					value: videoId || el.id
				};
			});
			await interaction.respond(results);
		}
	},
	async execute(interaction: ChatInputCommandInteraction) {
		// This relies on network requests, so give as much time as needed
		await interaction.deferReply({ flags: config.default.get("areRepliesEphemeral") ? MessageFlags.Ephemeral : undefined });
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
					const pathURL = URL.parse(path);
					const videoId = pathURL.searchParams.get("v");
					if (pathURL === null || !pathURL.hostname.includes("youtube.com")) {
						// If the user force-entered a non-URL, resolve to the top result
						const result = (await getSearchResults(path))[0];
						path = "https://www.youtube.com/watch?v=" + result.id;
						metadata.title = escapeMarkdown(result.title) || metadata.title;
						metadata.artist = escapeMarkdown(printArtists(result)) || metadata.artist;
						metadata.duration = Number(result.duration.seconds);
					} else {
						const data = await innertube.getBasicInfo(videoId);
						metadata.title = escapeMarkdown(data.basic_info.title) || metadata.title;
						metadata.artist = escapeMarkdown(data.basic_info.channel.name.replace(" - Topic", "")) || metadata.artist;
						metadata.duration = Number(data.basic_info.duration);
					}
					hasValidData = true;
					queue.addVideo(metadata, videoId);
					interaction.editReply(`Added "${toString(metadata)}" to queue.`);
				} catch (err) {
					console.error(err);
				}
				break;
			}
			case "playlist": {
				try {
					let path = interaction.options.getString("search") || "";
					const parsedPath = await parsePlaylistURL(path);
					let entries: YTNodes.MusicResponsiveListItem[];
					try {
						entries = await getPlaylistContents(parsedPath);
					} catch (err) {
						if (err.cause === "albumPlaylist") {
							await interaction.editReply(err.message);
							return;
						}
						const firstEntry = (await getPlaylistResults(path))[0];
						path = firstEntry.id;
						entries = await getPlaylistContents(path);
					}
					let unavailableCount = 0;
					for (const entry of entries) {
						// Verify that video is still available
						if (entry.id) {
							queue.addVideo(
								{
									title: entry.title,
									artist: printArtists(entry),
									duration: entry.duration.seconds || 0,
									format: null,
									gain: undefined
								},
								entry.id
							);
						} else {
							unavailableCount++;
						}
					}
					try {
						const playlistInfo = await innertube.getPlaylist(parsedPath);
						metadata.title = playlistInfo.info.title;
						metadata.artist = playlistInfo.info.author.name;
					} catch {
						// "Unviewable" playlists are just albums
						const playlistInfo = await innertube.music.getAlbum(parsedPath);
						metadata.title = playlistInfo.header.key("title").object()["text"];
						metadata.artist = playlistInfo.header.key("strapline_text_one").object()["text"];
					}
					hasValidData = true;
					let unavailableNote = "";
					if (unavailableCount > 0) unavailableNote = ` (${unavailableCount} item${unavailableCount > 1 ? "s" : ""} unavailable)`;
					interaction.editReply(
						`Added ${entries.length - unavailableCount} items from "${toString(metadata)}" to queue.${unavailableNote}`
					);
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
			if (interaction.guildId && !queue.getPlayingMetadata()) {
				const member = interaction.member as GuildMember;
				const channel = member.voice.channel;
				if (channel) {
					customStatus.showLoading();
					joinVoice(channel);
				} else {
					customStatus.showQueued();
				}
			}
		} else {
			await interaction.editReply(`The queue wasn't modified due to an error.`);
		}
	}
};

async function getSearchResults(query: string): Promise<YTNodes.MusicResponsiveListItem[]> {
	const entries = await Promise.all([innertube.music.search(query, { type: "song" }), innertube.music.search(query, { type: "video" })]);
	// Get the first 3 songs and the first 2 videos from the results
	return [...entries[0].songs.contents.slice(0, 3), ...entries[1].videos.contents.slice(0, 2)];
}

function printArtists(item: YTNodes.MusicResponsiveListItem) {
	const list = item.artists || item.authors;
	if (!list) return item.author?.name || "Various Artists";
	return list.map((el) => el.name.replace(" - Topic", "")).join(", ");
}

async function getPlaylistResults(query: string): Promise<YTNodes.MusicResponsiveListItem[]> {
	const entries = await Promise.all([
		innertube.music.search(query, { type: "album" }),
		innertube.music.search(query, { type: "playlist" })
	]);
	// Get the first 3 albums and the first 2 playlists from the results
	return [...entries[0].albums.contents.slice(0, 3), ...entries[1].playlists.contents.slice(0, 2)];
}

async function parsePlaylistURL(url: string) {
	if (!URL.canParse(url)) return url;
	const urlObj = new URL(url);
	return urlObj.searchParams.get("list") || "";
}

async function getPlaylistContents(path: string): Promise<YTNodes.MusicResponsiveListItem[]> {
	if (path.length === 17) {
		// Album
		return (await innertube.music.getAlbum(path)).contents;
	} else if (path.length === 41) {
		// Album playlist (unfortuately the API doesn't seem to support this)
		throw new Error(
			"Due to limitations imposed by YouTube, you can't add an official album by URL. Try one of the following:\n- Search for your album instead of pasting a URL\n- Find a community-generated version of the playlist\n- Create a public or unlisted playlist and add the album's contents",
			{ cause: "albumPlaylist" }
		);
	} else {
		// Normal playlist
		const contents = (await innertube.music.getPlaylist(path)).contents;
		return contents.filter((el) => el.is(YTNodes.MusicResponsiveListItem)); // TODO: Use continuation to load more than 100
	}
}
