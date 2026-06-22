import { type ChatInputCommandInteraction, MessageFlags, SlashCommandBuilder } from "discord.js";
import * as config from "config";
import { getVoiceConnection } from "@discordjs/voice";
import * as status from "../../util/customStatus.ts";
import { player } from "../../util/audioPlayer.ts";

export default {
	metadata: new SlashCommandBuilder().setName("resume").setDescription(`Resume audio playback.`),
	async execute(interaction: ChatInputCommandInteraction) {
		let replyContent = `Playback resumed.`;
		if (interaction.guildId && !getVoiceConnection(interaction.guildId)) {
			replyContent = `Join a voice channel to resume playback.`;
		} else if (!player.unpause()) {
			replyContent = `Playback is already unpaused.`;
		} else {
			status.showPlaying();
		}
		await interaction.reply({
			content: replyContent,
			flags: config.default.get("areRepliesEphemeral") ? MessageFlags.Ephemeral : undefined
		});
	}
};
