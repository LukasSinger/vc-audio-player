import https from "https";
import ytdl from "@distube/ytdl-core";
import { type AudioResource, createAudioResource } from "@discordjs/voice";
import type Stream from "stream";

export interface QueueItemMetadata {
	title: string;
	artist: string;
	duration: number;
	format: string | null;
}

interface QueueURLItem {
	type: "file" | "playlistVideo";
	metadata: QueueItemMetadata;
	url: string;
}

interface QueueVideoItem {
	type: "video";
	metadata: QueueItemMetadata;
	info: ytdl.videoInfo;
}

const downloadOptions: ytdl.downloadOptions = { filter: "audioonly", liveBuffer: 2000 };

let playing: AudioResource<QueueItemMetadata> | null = null;
const queue: (QueueURLItem | QueueVideoItem)[] = [];

export const get = () => {
	return queue;
};

export const size = () => {
	return queue.length;
};

export const getPlaying = () => {
	return playing;
};

export const toString = (item: QueueURLItem | QueueVideoItem | AudioResource<QueueItemMetadata>) => {
	return `${item.metadata.title} — ${item.metadata.artist}`;
};

export const addURL = async (type: QueueURLItem["type"], metadata: QueueItemMetadata, url: string) => {
	queue.push({ type: type, url: url, metadata: metadata });
};

export const addVideo = async (metadata: QueueItemMetadata, info: ytdl.videoInfo) => {
	queue.push({ type: "video", info: info, metadata: metadata });
};

export const next = async () => {
	playing = null;
	const entry = queue.shift();
	let stream: Stream.Readable | undefined;
	if (!entry) return;
	if (entry.type === "file") {
		// Adding a file
		stream = await new Promise((resolve) => {
			https.get(entry.url, async (res) => {
				resolve(res);
			});
		});
	} else if (entry.type === "video") {
		// Adding a YouTube video (already retrieved download info)
		stream = ytdl.downloadFromInfo(entry.info, downloadOptions);
	} else if (entry.type === "playlistVideo") {
		// Adding a YouTube video (need to retrieve download info)
		try {
			const info = await ytdl.getInfo(entry.url);
			stream = ytdl.downloadFromInfo(info, downloadOptions);
		} catch {
			console.error("Download failed (could be unavailable video)");
			return;
		}
	}
	if (!stream) return;
	const resource = createAudioResource(stream, {
		metadata: entry.metadata
	});
	playing = resource;
	return resource;
};

export const clear = () => {
	queue.length = 0;
	playing = null;
};
