import { type ChatInputCommandInteraction, MessageFlags, SlashCommandBuilder } from "discord.js";
import * as config from "config";
import * as customStatus from "../../util/customStatus.ts";
import { player } from "../../util/audioPlayer.ts";
import * as queue from "../../util/audioQueue.ts";

export default {
	metadata: new SlashCommandBuilder().setName("skip").setDescription(`Skip the currently playing item.`),
	async execute(interaction: ChatInputCommandInteraction) {
		let replyContent: string;
		if (!player.checkPlayable()) {
			replyContent = `Nothing to skip.`;
		} else {
			player.stop();
			customStatus.showLoading();
			replyContent = `Skipped "${queue.toString(queue.getPlaying())}".`;
		}
		await interaction.reply({
			content: replyContent,
			flags: config.default.get("areRepliesEphemeral") ? MessageFlags.Ephemeral : undefined
		});
	}
};
