import { type BaseInteraction, Events, MessageFlags } from "discord.js";
import { commands } from "../commands/commands.ts";

export default {
	name: Events.InteractionCreate,
	async execute(interaction: BaseInteraction) {
		if (!interaction.isAutocomplete() && !interaction.isCommand()) return;
		const command = commands.get(interaction.commandName);

		if (!command) {
			console.error(`[ERROR] No command matching ${interaction.commandName} was found.`);
			return;
		}

		if (interaction.isChatInputCommand()) {
			try {
				await command.execute(interaction);
			} catch (error) {
				console.error(error);
				if (interaction.replied || interaction.deferred) {
					await interaction.followUp({
						content: "There was an error while executing this command!",
						flags: MessageFlags.Ephemeral
					});
				} else {
					await interaction.reply({ content: "There was an error while executing this command!", flags: MessageFlags.Ephemeral });
				}
			}
		} else if (interaction.isAutocomplete()) {
			try {
				await command.autocomplete(interaction);
			} catch (error) {
				console.error(error);
			}
		}
	}
};
