import { type ChatInputCommandInteraction, MessageFlags, SlashCommandBuilder } from "discord.js";
import * as config from "config";
import { player } from "../../util/audioPlayer.ts";
import * as customStatus from "../../util/customStatus.ts";
import * as queue from "../../util/audioQueue.ts";

export default {
	metadata: new SlashCommandBuilder().setName("clear").setDescription(`Clear the queue and end playback.`),
	async execute(interaction: ChatInputCommandInteraction) {
		queue.clear();
		player.stop();
		customStatus.showEmpty();
		await interaction.reply({
			content: `Queue cleared.`,
			flags: config.default.get("areRepliesEphemeral") ? MessageFlags.Ephemeral : undefined
		});
	}
};
