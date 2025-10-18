// Based on https://github.com/LuanRT/googlevideo/tree/f2b87517c5a7835a60a1d976b2b4b8eab397ea14/examples/downloader/utils

import { Readable } from "stream";
import Innertube, { Constants, Platform, UniversalCache, YTNodes } from "youtubei.js";
import type { IPlayerResponse, Misc, Types } from "youtubei.js";
import type { ReloadPlaybackContext } from "googlevideo/protos";
import { SabrStream, type SabrPlaybackOptions } from "googlevideo/sabr-stream";
import { EnabledTrackTypes } from "googlevideo/utils";

import { BG, type BgConfig } from "bgutils-js";
import { JSDOM } from "jsdom";

interface SabrFormat {
	itag: number;
	lastModified: string;
	xtags?: string;
	width?: number;
	height?: number;
	contentLength?: number;
	audioTrackId?: string;
	mimeType?: string;
	isDrc?: boolean;
	quality?: string;
	qualityLabel?: string;
	averageBitrate?: number;
	bitrate: number;
	audioQuality?: string;
	loudnessDb?: number;
	approxDurationMs: number;
	language?: string | null;
	isDubbed?: boolean;
	isAutoDubbed?: boolean;
	isDescriptive?: boolean;
	isSecondary?: boolean;
	isOriginal?: boolean;
}

interface StreamResults {
	videoStream: ReadableStream;
	audioStream: ReadableStream;
	selectedFormats: {
		videoFormat: SabrFormat;
		audioFormat: SabrFormat;
	};
	videoTitle: string;
}

Platform.shim.eval = async (data: Types.BuildScriptResult, env: Record<string, Types.VMPrimative>) => {
	const properties = [];

	if (env.n) {
		properties.push(`n: exportedVars.nFunction("${env.n}")`);
	}

	if (env.sig) {
		properties.push(`sig: exportedVars.sigFunction("${env.sig}")`);
	}

	const code = `${data.output}\nreturn { ${properties.join(", ")} }`;

	return new Function(code)();
};

export async function getStream(videoId: string) {
	try {
		const { streamResults } = await createSabrStream(videoId, {
			enabledTrackTypes: EnabledTrackTypes.AUDIO_ONLY
		});
		const loudnessDb = streamResults.selectedFormats.audioFormat.loudnessDb;
		let gain: number;
		if (loudnessDb) gain = -loudnessDb - 4;
		return { stream: Readable.fromWeb(streamResults.audioStream), gain: gain };
	} catch (error) {
		console.error("A YouTube.js error occurred.");
		throw new Error(error);
	}
}

/**
 * Fetches video details and streaming information from YouTube.
 */
async function makePlayerRequest(
	innertube: Innertube,
	videoId: string,
	reloadPlaybackContext?: ReloadPlaybackContext
): Promise<IPlayerResponse> {
	const watchEndpoint = new YTNodes.NavigationEndpoint({ watchEndpoint: { videoId } });

	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	const extraArgs: Record<string, any> = {
		playbackContext: {
			adPlaybackContext: { pyv: true },
			contentPlaybackContext: {
				vis: 0,
				splay: false,
				lactMilliseconds: "-1",
				signatureTimestamp: innertube.session.player?.signature_timestamp
			}
		},
		contentCheckOk: true,
		racyCheckOk: true
	};

	if (reloadPlaybackContext) {
		extraArgs.playbackContext.reloadPlaybackContext = reloadPlaybackContext;
	}

	return await watchEndpoint.call<IPlayerResponse>(innertube.actions, { ...extraArgs, parse: true });
}

/**
 * Initializes Innertube client and sets up SABR streaming for a YouTube video.
 */
export async function createSabrStream(
	videoId: string,
	options: SabrPlaybackOptions
): Promise<{
	innertube: Innertube;
	streamResults: StreamResults;
}> {
	const innertube = await Innertube.create({ cache: new UniversalCache(false) });
	const webPoTokenResult = await generateWebPoToken(videoId);

	// Get video metadata.
	const playerResponse = await makePlayerRequest(innertube, videoId);
	const videoTitle = playerResponse.video_details?.title || "Unknown Video";

	// Now get the streaming information.
	const serverAbrStreamingUrl = await innertube.session.player?.decipher(playerResponse.streaming_data?.server_abr_streaming_url);
	const videoPlaybackUstreamerConfig =
		playerResponse.player_config?.media_common_config.media_ustreamer_request_config?.video_playback_ustreamer_config;

	if (!videoPlaybackUstreamerConfig) throw new Error("ustreamerConfig not found");
	if (!serverAbrStreamingUrl) throw new Error("serverAbrStreamingUrl not found");

	const sabrFormats = playerResponse.streaming_data?.adaptive_formats.map(buildSabrFormat) || [];

	const serverAbrStream = new SabrStream({
		formats: sabrFormats,
		serverAbrStreamingUrl,
		videoPlaybackUstreamerConfig,
		poToken: webPoTokenResult.poToken,
		clientInfo: {
			clientName: parseInt(
				Constants.CLIENT_NAME_IDS[innertube.session.context.client.clientName as keyof typeof Constants.CLIENT_NAME_IDS]
			),
			clientVersion: innertube.session.context.client.clientVersion
		}
	});

	// Handle player response reload events (e.g, when IP changes, or formats expire).
	serverAbrStream.on("reloadPlayerResponse", async (reloadPlaybackContext) => {
		const playerResponse = await makePlayerRequest(innertube, videoId, reloadPlaybackContext);

		const serverAbrStreamingUrl = await innertube.session.player?.decipher(playerResponse.streaming_data?.server_abr_streaming_url);
		const videoPlaybackUstreamerConfig =
			playerResponse.player_config?.media_common_config.media_ustreamer_request_config?.video_playback_ustreamer_config;

		if (serverAbrStreamingUrl && videoPlaybackUstreamerConfig) {
			serverAbrStream.setStreamingURL(serverAbrStreamingUrl);
			serverAbrStream.setUstreamerConfig(videoPlaybackUstreamerConfig);
		}
	});

	const { videoStream, audioStream, selectedFormats } = await serverAbrStream.start(options);

	return {
		innertube,
		streamResults: {
			videoStream,
			audioStream,
			selectedFormats,
			videoTitle
		}
	};
}

function buildSabrFormat(formatStream: Misc.Format): SabrFormat {
	return {
		itag: formatStream.itag,
		lastModified: formatStream.last_modified_ms || String(formatStream.last_modified) || "0",
		xtags: formatStream.xtags,
		width: formatStream.width,
		height: formatStream.height,
		mimeType: formatStream.mime_type,
		audioQuality: formatStream.audio_quality,
		bitrate: formatStream.bitrate,
		averageBitrate: formatStream.average_bitrate,
		quality: formatStream.quality,
		qualityLabel: formatStream.quality_label,
		audioTrackId: formatStream.audio_track?.id,
		approxDurationMs: formatStream.approx_duration_ms,
		contentLength: formatStream.content_length,
		loudnessDb: formatStream.loudness_db,

		// YouTube.js-specific properties.
		isDrc: formatStream.is_drc,
		isAutoDubbed: formatStream.is_auto_dubbed,
		isDescriptive: formatStream.is_descriptive,
		isDubbed: formatStream.is_dubbed,
		language: formatStream.language,
		isOriginal: formatStream.is_original,
		isSecondary: formatStream.is_secondary
	};
}

async function generateWebPoToken(contentBinding: string) {
	const requestKey = "O43z0dpjhgX20SCx4KAo";

	if (!contentBinding) throw new Error("Could not get visitor data");

	const dom = new JSDOM();

	Object.assign(globalThis, {
		window: dom.window,
		document: dom.window.document
	});

	const bgConfig: BgConfig = {
		fetch: (input: string | URL | globalThis.Request, init?: RequestInit) => fetch(input, init),
		globalObj: globalThis,
		identifier: contentBinding,
		requestKey
	};

	const bgChallenge = await BG.Challenge.create(bgConfig);

	if (!bgChallenge) throw new Error("Could not get challenge");

	const interpreterJavascript = bgChallenge.interpreterJavascript.privateDoNotAccessOrElseSafeScriptWrappedValue;

	if (interpreterJavascript) {
		new Function(interpreterJavascript)();
	} else throw new Error("Could not load VM");

	const poTokenResult = await BG.PoToken.generate({
		program: bgChallenge.program,
		globalName: bgChallenge.globalName,
		bgConfig
	});

	const placeholderPoToken = BG.PoToken.generatePlaceholder(contentBinding);

	return {
		visitorData: contentBinding,
		placeholderPoToken,
		poToken: poTokenResult.poToken
	};
}
