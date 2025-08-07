// Based on https://github.com/LuanRT/googlevideo/blob/9a0572263fb8f08c6fa7fa9f65ba9a582f66b2f9/examples/downloader/main.ts

import { Readable } from "stream";
import Innertube, { Constants, type IPlayerResponse, UniversalCache, YTNodes } from "youtubei.js";
import type { SabrFormat } from "googlevideo/shared-types";
import type { ReloadPlaybackContext } from "googlevideo/protos";
import { SabrStream, type SabrPlaybackOptions } from "googlevideo/sabr-stream";
import { EnabledTrackTypes, buildSabrFormat } from "googlevideo/utils";

import { BG, type BgConfig } from "bgutils-js";
import { JSDOM } from "jsdom";

interface StreamResults {
	videoStream: ReadableStream;
	audioStream: ReadableStream;
	selectedFormats: {
		videoFormat: SabrFormat;
		audioFormat: SabrFormat;
	};
	videoTitle: string;
}

export async function getStream(videoId: string) {
	try {
		const { streamResults } = await createSabrStream(videoId, {
			preferWebM: true,
			preferOpus: true,
			videoQuality: "720p",
			audioQuality: "AUDIO_QUALITY_MEDIUM",
			enabledTrackTypes: EnabledTrackTypes.VIDEO_AND_AUDIO
		});
		return Readable.fromWeb(streamResults.audioStream);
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
				signatureTimestamp: innertube.session.player?.sts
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
	const innertube = await Innertube.create({ cache: new UniversalCache(true) });
	const webPoTokenResult = await generateWebPoToken(innertube.session.context.client.visitorData || "");

	// Get video metadata.
	const playerResponse = await makePlayerRequest(innertube, videoId);
	const videoTitle = playerResponse.video_details?.title || "Unknown Video";

	// Now get the streaming information.
	const serverAbrStreamingUrl = innertube.session.player?.decipher(playerResponse.streaming_data?.server_abr_streaming_url);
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

		const serverAbrStreamingUrl = innertube.session.player?.decipher(playerResponse.streaming_data?.server_abr_streaming_url);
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

async function generateWebPoToken(visitorData: string) {
	const requestKey = "O43z0dpjhgX20SCx4KAo";

	if (!visitorData) throw new Error("Could not get visitor data");

	const dom = new JSDOM();

	Object.assign(globalThis, {
		window: dom.window,
		document: dom.window.document
	});

	const bgConfig: BgConfig = {
		fetch: (input: string | URL | globalThis.Request, init?: RequestInit) => fetch(input, init),
		globalObj: globalThis,
		identifier: visitorData,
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

	const placeholderPoToken = BG.PoToken.generatePlaceholder(visitorData);

	return {
		visitorData,
		placeholderPoToken,
		poToken: poTokenResult.poToken
	};
}
