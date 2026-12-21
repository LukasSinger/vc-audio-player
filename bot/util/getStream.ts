/*
MIT License

Copyright (c) 2024 LuanRT

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
*/

/* The majority of the following code is adapted from the examples below, for which the above license applies:
- https://github.com/LuanRT/googlevideo/tree/f2b87517c5a7835a60a1d976b2b4b8eab397ea14/examples/downloader
- https://github.com/LuanRT/BgUtils/blob/3fa040236c40311dce7e7dce708e708c98fb7447/examples/index-innertube.ts
*/

import { Readable } from "stream";
import Innertube, { Constants, Platform, UniversalCache, YTNodes } from "youtubei.js";
import type { IPlayerResponse, IRawResponse, Types } from "youtubei.js";
import type { ReloadPlaybackContext } from "googlevideo/protos";
import { PlayabilityStatus, SabrStream, type SabrPlaybackOptions } from "googlevideo/sabr-stream";
import { buildSabrFormat, EnabledTrackTypes } from "googlevideo/utils";

import { BotGuardClient } from "bgutils-js/botguard";
import { type WebPoSignalOutput } from "bgutils-js/shared-types";
import { buildURL, getHeaders, parseLooseJSON, USER_AGENT } from "bgutils-js/utils";
import { WebPoMinter } from "bgutils-js/webpo";
import { JSDOM } from "jsdom";

interface StreamResults {
	audioStream: ReadableStream;
	loudnessDb: number;
}

Platform.shim.eval = async (data: Types.BuildScriptResult) => new Function(data.output)();

export async function getStream(videoId: string) {
	try {
		const innertube = await Innertube.create({ cache: new UniversalCache(true) });
		const playerResponse = await makePlayerRequest(innertube, videoId);
		const { streamResults } = await createSabrStream(playerResponse, innertube, {
			audioPreferences: {
				dynamicRangeCompression: false,
				voiceBoost: false
			},
			enabledTrackTypes: EnabledTrackTypes.AUDIO_ONLY,
			isPostLiveDvr: !!playerResponse.video_details?.is_post_live_dvr
		});
		let gain: number;
		if (streamResults.loudnessDb) gain = -streamResults.loudnessDb - 4; // normalizes most audio to -7 dB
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
				signatureTimestamp: innertube.session.player?.signature_timestamp
			}
		},
		contentCheckOk: true,
		racyCheckOk: true,
		client: "VISIONOS"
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
	playerResponse: IPlayerResponse,
	innertube: Innertube,
	options: SabrPlaybackOptions
): Promise<{
	innertube: Innertube;
	streamResults: StreamResults;
}> {
	const videoId = playerResponse.video_details?.id;
	const webpoMinter = await getWebPoMinter();
	const poTokenParam = `&pot=${await webpoMinter.mintAsWebsafeString(videoId)}`;
	const serverAbrStreamingUrl =
		(await innertube.session.player?.decipher(playerResponse.streaming_data?.server_abr_streaming_url)) + poTokenParam;
	const videoPlaybackUstreamerConfig =
		playerResponse.player_config?.media_common_config.media_ustreamer_request_config?.video_playback_ustreamer_config;

	if (!videoPlaybackUstreamerConfig) throw new Error("ustreamerConfig not found");
	if (!serverAbrStreamingUrl) throw new Error("serverAbrStreamingUrl not found");

	const sabrFormats = playerResponse.streaming_data?.adaptive_formats.map(buildSabrFormat) || [];
	const heartbeatParams = playerResponse.heartbeat_params;

	const serverAbrStream = new SabrStream({
		videoId: videoId,
		formats: sabrFormats,
		serverAbrStreamingUrl,
		videoPlaybackUstreamerConfig,
		heartbeatParams: {
			heartbeatToken: heartbeatParams?.heartbeat_token,
			heartbeatServerData: heartbeatParams?.heartbeat_server_data,
			intervalMilliseconds: heartbeatParams?.interval_milliseconds
		},
		clientInfo: {
			clientName: parseInt(
				Constants.CLIENT_NAME_IDS[innertube.session.context.client.clientName as keyof typeof Constants.CLIENT_NAME_IDS]
			),
			clientVersion: innertube.session.context.client.clientVersion
		},
		callbacks: {
			onMintPoToken: () => webpoMinter.mint(videoId),
			onReloadPlayerResponse: async (playbackContext) => {
				const playerResponse = await makePlayerRequest(innertube, videoId, playbackContext);
				const serverAbrStreamingUrl =
					(await innertube.session.player?.decipher(playerResponse.streaming_data?.server_abr_streaming_url)) + poTokenParam;
				const videoPlaybackUstreamerConfig =
					playerResponse.player_config?.media_common_config.media_ustreamer_request_config?.video_playback_ustreamer_config;

				if (!serverAbrStreamingUrl || !videoPlaybackUstreamerConfig) {
					throw new Error("Missing serverAbrStreamingUrl or videoPlaybackUstreamerConfig in reloaded player response");
				}

				return {
					videoPlaybackUstreamerConfig,
					serverAbrStreamingUrl
				};
			},
			onCheckHeartbeat: async (innertubeRequestBody) => {
				const heartbeatResponse = await innertube.actions.execute("/player/heartbeat", {
					...innertubeRequestBody,
					parse: true
				});

				if (!heartbeatResponse.playability_status || !heartbeatResponse.playability_status_memo) {
					throw new Error("Invalid heartbeat response: missing playability_status");
				}

				const status = heartbeatResponse.playability_status.status as PlayabilityStatus;
				const pollDelayMs = heartbeatResponse.poll_delay_ms;
				const liveStreamability = heartbeatResponse.playability_status_memo?.getType(YTNodes.LiveStreamability).first();
				const displayEndscreen = !!liveStreamability.display_endscreen;
				const offlineSlate = liveStreamability.offline_slate;
				const broadcastId = liveStreamability.broadcast_id;

				return {
					status,
					displayEndscreen,
					offlineSlatePresent: !!offlineSlate,
					offlineSlateButtonsPresent: !!offlineSlate?.action_buttons.length,
					broadcastId,
					pollDelayMs
				};
			}
		}
	});

	const { audioStream, selectedFormats } = serverAbrStream.start(options);

	// Get loudnessDb by comparing to initial format data (not passed through SABR due to YouTube limitation)
	const fullFormats = playerResponse.streaming_data?.adaptive_formats;
	const fullSelectedFormat = fullFormats.find((fmt) => fmt.itag === selectedFormats.audioFormat.itag);
	const loudnessDb = fullSelectedFormat.loudness_db;

	return {
		innertube,
		streamResults: {
			audioStream,
			loudnessDb
		}
	};
}

async function getWebPoMinter() {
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

	// stub to prevent botguard from throwing.
	// @TODO: proper solution if ever needed
	dom.window.HTMLCanvasElement.prototype.getContext = function (contextId: string) {
		if (contextId !== "2d") return null;
		return {
			fillRect: () => {},
			clearRect: () => {},
			getImageData: (_x: number, _y: number, w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
			putImageData: () => {},
			createImageData: () => [],
			setTransform: () => {},
			drawImage: () => {},
			save: () => {},
			fillText: () => {},
			restore: () => {},
			beginPath: () => {},
			moveTo: () => {},
			lineTo: () => {},
			closePath: () => {},
			stroke: () => {},
			translate: () => {},
			scale: () => {},
			rotate: () => {},
			arc: () => {},
			fill: () => {},
			measureText: () => ({ width: 0 }),
			transform: () => {},
			rect: () => {},
			clip: () => {}
		};
		// eslint-disable-next-line @typescript-eslint/no-explicit-any
	} as any;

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
		headers: getHeaders(),
		body: JSON.stringify([requestKey, botguardResponse])
	});
	const integrityTokenJson = (await integrityTokenResponse.json()) as [string, number, number, string];
	const [integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken] = integrityTokenJson;
	const integrityTokenData = { integrityToken, estimatedTtlSecs, mintRefreshThreshold, websafeFallbackToken };
	return await WebPoMinter.create(integrityTokenData, webPoSignalOutput);
}
