import https from "https";
import Stream from "stream";
import { type AudioResource, createAudioResource } from "@discordjs/voice";
import { getStream } from "./getStream.ts";
import * as metadata from "./metadata.ts";

interface QueueFileItem {
	type: "file";
	metadata: metadata.Item;
	url: string;
}

interface QueueVideoItem {
	type: "video";
	metadata: metadata.Item;
	id: string;
}

type QueueItem = QueueFileItem | QueueVideoItem;

let playing: AudioResource<metadata.Item> | null = null;
let playingMetadata: metadata.Item | null = null;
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

export function toString(item: QueueItem | AudioResource<metadata.Item>) {
	if (item?.metadata) return metadata.toString(item.metadata);
	else return "";
}

export const addFile = async (metadata: metadata.Item, url: string) => {
	queue.push({ type: "file", url: url, metadata: metadata });
};

export const addVideo = async (metadata: metadata.Item, id: string) => {
	queue.push({ type: "video", id: id, metadata: metadata });
};

export const next = async () => {
	playing = null;
	const entry = queue.shift();
	if (!entry) return;
	playingMetadata = entry.metadata;
	let stream: Stream.Readable | undefined;
	if (entry.metadata.gain === undefined) entry.metadata.gain = -7;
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
			if (streamData.gain) entry.metadata.gain = streamData.gain;
		}
	} catch (error) {
		throw new Error(error);
	}
	if (stream === undefined) return;
	console.log("Creating audio resource");
	const resource = createAudioResource(stream, {
		metadata: entry.metadata,
		inlineVolume: entry.metadata.gain !== 0
	});
	resource.volume?.setVolumeDecibels(entry.metadata.gain);
	playing = resource;
	return resource;
};

export const clear = () => {
	queue.length = 0;
	playing = null;
	playingMetadata = null;
};
