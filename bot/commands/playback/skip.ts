import { type ChatInputCommandInteraction, MessageFlags, SlashCommandBuilder } from "discord.js";
import * as customStatus from "../../util/customStatus.ts";
import { player } from "../../util/audioPlayer.ts";
import * as queue from "../../util/audioQueue.ts";

export default {
	metadata: new SlashCommandBuilder().setName("skip").setDescription(`Skip the currently playing item.`),
	async execute(interaction: ChatInputCommandInteraction) {
		let replyContent = `Skipped "${queue.toString(queue.getPlaying())}".`;
		if (!player.checkPlayable()) {
			replyContent = `Nothing to skip.`;
		} else {
			player.stop();
			customStatus.showLoading();
		}
		await interaction.reply({
			content: replyContent,
			flags: MessageFlags.Ephemeral
		});
	}
};
