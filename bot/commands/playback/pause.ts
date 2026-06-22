import { type ChatInputCommandInteraction, MessageFlags, SlashCommandBuilder } from "discord.js";
import * as config from "config";
import { getVoiceConnection } from "@discordjs/voice";
import * as customStatus from "../../util/customStatus.ts";
import { player } from "../../util/audioPlayer.ts";

export default {
	metadata: new SlashCommandBuilder().setName("pause").setDescription(`Pause audio playback.`),
	async execute(interaction: ChatInputCommandInteraction) {
		let replyContent = `Playback paused. Use \`/resume\` to continue playback.`;
		if (!player.pause() || (interaction.guildId && !getVoiceConnection(interaction.guildId))) {
			replyContent = `Playback is already paused.`;
		} else {
			customStatus.showPaused();
		}
		await interaction.reply({
			content: replyContent,
			flags: config.default.get("areRepliesEphemeral") ? MessageFlags.Ephemeral : undefined
		});
	}
};
