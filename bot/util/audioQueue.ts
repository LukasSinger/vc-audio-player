import https from "https";
import Stream from "stream";
import { type AudioResource, createAudioResource } from "@discordjs/voice";
import { getStream } from "./getStream.ts";
import * as metadata from "./metadata.ts";

export interface QueueItemMetadata {
	title: string;
	artist: string;
	duration: number;
	format: string | null;
}

interface QueueFileItem {
	type: "file";
	metadata: QueueItemMetadata;
	url: string;
}

interface QueueVideoItem {
	type: "video";
	metadata: QueueItemMetadata;
	id: string;
}

type QueueItem = QueueFileItem | QueueVideoItem;

let playing: AudioResource<QueueItemMetadata> | null = null;
let playingMetadata: QueueItemMetadata | null = null;
const queue: QueueItem[] = [];

export const get = () => {
	return queue;
};

export const size = () => {
	return queue.length;
};

export const getPlaying = () => {
	return playing;
};

export const getPlayingMetadata = () => {
	return playingMetadata;
};

export function toString(item: QueueItem | AudioResource<QueueItemMetadata>) {
	if (item?.metadata) return metadata.toString(item.metadata);
	else return "";
}

export const addFile = async (metadata: QueueItemMetadata, url: string) => {
	queue.push({ type: "file", url: url, metadata: metadata });
};

export const addVideo = async (metadata: QueueItemMetadata, id: string) => {
	queue.push({ type: "video", id: id, metadata: metadata });
};

export const next = async () => {
	playing = null;
	const entry = queue.shift();
	if (!entry) return;
	playingMetadata = entry.metadata;
	let stream: Stream.Readable | undefined;
	let gain = -10; // if no gain info is available
	try {
		if (entry.type === "file") {
			// Adding a file
			stream = await new Promise((resolve) => {
				https.get(entry.url, async (res) => {
					resolve(res);
				});
			});
		} else if (entry.type === "video") {
			const streamData = await getStream(entry.id);
			stream = streamData.stream;
			if (streamData.gain) gain = streamData.gain;
		}
	} catch (error) {
		throw new Error(error);
	}
	if (stream === undefined) return;
	console.log("Creating audio resource");
	const resource = createAudioResource(stream, {
		metadata: entry.metadata,
		inlineVolume: entry.type === "video"
	});
	resource.volume?.setVolumeDecibels(gain);
	playing = resource;
	return resource;
};

export const clear = () => {
	queue.length = 0;
	playing = null;
	playingMetadata = null;
};
