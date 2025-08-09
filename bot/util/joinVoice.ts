import { type VoiceBasedChannel } from "discord.js";
import { AudioPlayerStatus, VoiceConnectionStatus, entersState, joinVoiceChannel } from "@discordjs/voice";
import { player } from "./audioPlayer.ts";
import * as queue from "./audioQueue.ts";
import * as customStatus from "./customStatus.ts";
import { toString } from "./metadata.ts";

export function joinVoice(channel: VoiceBasedChannel) {
	const connection = joinVoiceChannel({
		channelId: channel.id,
		guildId: channel.guild.id,
		adapterCreator: channel.guild.voiceAdapterCreator
	});
	connection.once(VoiceConnectionStatus.Ready, async () => {
		connection.subscribe(player);
		while (queue.size() > 0 || queue.getPlaying()) {
			try {
				if (!player.checkPlayable()) {
					console.log("Acquiring next in queue...");
					const next = await queue.next();
					console.log(next?.metadata);
					if (next) player.play(next);
					else break;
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
		try {
			connection.destroy();
		} catch (err) {
			console.error(err);
		}
		customStatus.showEmpty();
	});
}
