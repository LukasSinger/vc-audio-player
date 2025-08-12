import https from "https";
import type Stream from "stream";
import type { Attachment } from "discord.js";
import { parseStream } from "music-metadata";

export interface Item {
	title: string;
	artist: string;
	duration: number;
	format: string | null;
	gain: number | undefined;
}

export function toString(metadata: { title: string; artist?: string }) {
	if (!metadata.artist) return metadata.title;
	else return `${metadata.title} — ${metadata.artist}`;
}

export async function getFileMetadata(file: Attachment) {
	try {
		const stream = await new Promise<Stream.Readable>((resolve) => {
			https.get(file.url, async (res) => {
				resolve(res);
			});
		});
		const metadata = await parseStream(
			stream,
			{ mimeType: file.contentType, size: file.size, path: file.name },
			{ skipCovers: true, skipPostHeaders: true }
		);
		// Assume any ReplayGain tags found are "good enough"
		return { title: metadata.common.title, artist: metadata.common.artist, gain: metadata.common.replaygain_track_gain?.dB };
	} catch (error) {
		console.error(`There was an error parsing the metadata of "${file.name}": ${error}`);
		return undefined;
	}
}
