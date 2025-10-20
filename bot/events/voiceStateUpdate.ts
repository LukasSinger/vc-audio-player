import { Events, type VoiceChannel, type VoiceState } from "discord.js";
import { getVoiceConnection } from "@discordjs/voice";
import * as config from "config";
import * as queue from "../util/audioQueue.ts";
import * as customStatus from "../util/customStatus.ts";
import { joinVoice } from "../util/joinVoice.ts";
import { player } from "../util/audioPlayer.ts";

export default {
	name: Events.VoiceStateUpdate,
	async execute(oldState: VoiceState, newState: VoiceState) {
		if (newState.member?.id != config.default.get("clientId")) {
			// Ignore the bot joining or leaving
			if (getVoiceConnection(newState.guild.id) == undefined) {
				if (newState.channel?.members.size && (queue.size() > 0 || player.checkPlayable())) {
					if (!queue.getPlaying()) customStatus.showLoading();
					joinVoice(newState.channel);
				}
			} else {
				const connection = getVoiceConnection(newState.guild.id);
				const cid = connection?.joinConfig.channelId;
				if (!cid) return;
				const channel = (await newState.client.channels.fetch(cid)) as VoiceChannel;
				if (channel?.members.size == 1 && cid == oldState.channel?.id) {
					// Disconnect if the bot is the only one left
					connection?.destroy();
					if (queue.size() > 0 || player.checkPlayable()) customStatus.showPaused();
				}
			}
		}
	}
};
