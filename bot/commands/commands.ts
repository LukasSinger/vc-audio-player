import { type AutocompleteInteraction, type BaseInteraction, Collection, type SlashCommandBuilder } from "discord.js";
import { forEachCommand } from "../util/forEachCommand.ts";

export interface Command {
	metadata: SlashCommandBuilder;
	autocomplete: (interaction: AutocompleteInteraction) => Promise<void>;
	execute: (interaction: BaseInteraction) => Promise<void>;
}

export const commands = new Collection<string, Command>();

export const initCommands = async () => {
	await forEachCommand(import.meta.dirname, (command: Command) => commands.set(command.metadata.name, command));
};
