import https from "https";
import type Stream from "stream";
import type { Attachment } from "discord.js";
import { parseStream } from "music-metadata";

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
		return { title: metadata.common.title, artist: metadata.common.artist };
	} catch (error) {
		console.error(`There was an error parsing the metadata of "${file.name}": ${error}`);
		return undefined;
	}
}
