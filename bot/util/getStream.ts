/*
MIT License

Copyright (c) 2024 LuanRT

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
*/

/* The majority of the following code is adapted from the examples below, for which the above license applies:
- https://github.com/LuanRT/googlevideo/tree/f2b87517c5a7835a60a1d976b2b4b8eab397ea14/examples/downloader/utils
- https://github.com/LuanRT/BgUtils/blob/3fa040236c40311dce7e7dce708e708c98fb7447/examples/index-innertube.ts
*/

import { Readable } from "stream";
import Innertube, { Constants, Platform, UniversalCache, YTNodes } from "youtubei.js";
import type { IPlayerResponse, IRawResponse, Misc, Types } from "youtubei.js";
import type { ReloadPlaybackContext } from "googlevideo/protos";
import { SabrStream, type SabrPlaybackOptions } from "googlevideo/sabr-stream";
import { EnabledTrackTypes } from "googlevideo/utils";

import { BotGuardClient } from "bgutils-js/botguard";
import { type WebPoSignalOutput } from "bgutils-js/shared-types";
import { buildURL, GOOG_API_KEY, parseLooseJSON, USER_AGENT } from "bgutils-js/utils";
import { WebPoMinter } from "bgutils-js/webpo";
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

Platform.shim.eval = async (data: Types.BuildScriptResult) => new Function(data.output)();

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
	const poToken = await generateWebPoToken(videoId);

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
		poToken: poToken,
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

async function generateWebPoToken(videoId: string) {
	// BotGuard Initialization
	const dom = new JSDOM('<!DOCTYPE html><html lang="en"><head><title></title></head><body></body></html>', {
		url: "https://www.youtube.com/",
		referrer: "https://www.youtube.com/",
		userAgent: USER_AGENT
	});

	const pageResponse = await fetch("https://www.youtube.com", {
		headers: {
			accept: "*/*",
			"accept-language": "en-US,en;q=0.7",
			"user-agent": USER_AGENT
		}
	});

	const pageHtml = await pageResponse.text();

	const ytConfig = pageHtml.match(/ytcfg\.set\(({.+?})\);/s)?.[1];
	if (!ytConfig) {
		throw new Error("Could not find ytcfg in page HTML");
	}

	dom.window.yt = { config_: JSON.parse(ytConfig) /* Needed because of EVENT_ID */ };

	Object.assign(globalThis, {
		yt: dom.window.yt,
		window: dom.window,
		document: dom.window.document,
		location: dom.window.location,
		origin: dom.window.origin
	});

	if (!("navigator" in globalThis)) {
		Object.defineProperty(globalThis, "navigator", { value: dom.window.navigator });
	}

	const initialAttestationData = pageHtml.match(/window\.ytAtN\(\s*({[\s\S]*?})\s*\)/);

	if (!initialAttestationData) {
		throw new Error("Could not find challenge in page HTML");
	}

	const initialAttestationDataJson = parseLooseJSON(initialAttestationData[1]);
	const challengeResponse = initialAttestationDataJson.R as IRawResponse;

	if (!challengeResponse.bgChallenge) throw new Error("Could not get challenge");

	const interpreterUrl = challengeResponse.bgChallenge.interpreterUrl.privateDoNotAccessOrElseTrustedResourceUrlWrappedValue;
	const bgScriptResponse = await fetch(`https:${interpreterUrl}`);
	const interpreterJavascript = await bgScriptResponse.text();

	if (interpreterJavascript) {
		new Function(interpreterJavascript)();
	} else throw new Error("Could not load VM");

	const botguard = await BotGuardClient.create({
		program: challengeResponse.bgChallenge.program,
		globalName: challengeResponse.bgChallenge.globalName,
		globalObject: globalThis
	});

	// WebPO Token Generation
	const webPoSignalOutput: WebPoSignalOutput = [];
	const botguardResponse = await botguard.snapshot({ webPoSignalOutput });
	const requestKey = "O43z0dpjhgX20SCx4KAo";

	const integrityTokenResponse = await fetch(buildURL("GenerateIT", true), {
		method: "POST",
		headers: {
			"content-type": "application/json+protobuf",
			"x-goog-api-key": GOOG_API_KEY,
			"x-user-agent": "grpc-web-javascript/0.1",
			"user-agent": USER_AGENT
		},
		body: JSON.stringify([requestKey, botguardResponse])
	});
	const integrityTokenJson = (await integrityTokenResponse.json()) as [string, number, number, string];
	const [integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken] = integrityTokenJson;
	const integrityTokenData = { integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken };
	const webPoMinter = await WebPoMinter.create(integrityTokenData, webPoSignalOutput);

	const contentPoToken = await webPoMinter.mintAsWebsafeString(videoId);
	return contentPoToken;
}
