import { type VoiceBasedChannel } from "discord.js";
import { AudioPlayerStatus, type VoiceConnection, VoiceConnectionStatus, entersState, joinVoiceChannel } from "@discordjs/voice";
import { player } from "./audioPlayer.ts";
import * as queue from "./audioQueue.ts";
import * as customStatus from "./customStatus.ts";
import { toString } from "./metadata.ts";

let connection: VoiceConnection;

export async function joinVoice(channel: VoiceBasedChannel) {
	if (!connection || connection.state.status === VoiceConnectionStatus.Destroyed) {
		connection = joinVoiceChannel({
			channelId: channel.id,
			guildId: channel.guild.id,
			adapterCreator: channel.guild.voiceAdapterCreator
		});
		await new Promise<void>((resolve) => connection.once(VoiceConnectionStatus.Ready, () => resolve()));
		connection.subscribe(player);
	}
	if (!queue.getPlayingMetadata()) {
		while (queue.size() > 0 || queue.getPlaying()) {
			try {
				if (!player.checkPlayable()) {
					if (queue.size() > 0) {
						console.log("Acquiring next in queue...");
						const next = await queue.next();
						console.log(next.metadata);
						player.play(next);
					} else {
						console.log("Finished queue.");
						break;
					}
				}
				await entersState(player, AudioPlayerStatus.Playing, 30000); // max 32-bit signed value
				if (queue.getPlaying()) customStatus.showPlaying();
				console.log("Waiting for playback to finish...");
				await entersState(player, AudioPlayerStatus.Idle, 2147483647); // max 32-bit signed value
			} catch (error) {
				console.error("Playback failed!");
				console.error(error);
				channel.send(`There was a problem playing ${toString(queue.getPlayingMetadata())}.`);
			}
		}
		queue.clear();
		customStatus.showEmpty();
	}
}
