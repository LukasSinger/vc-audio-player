import fs from "node:fs";
import path from "node:path";
import { type Command } from "../commands/commands.ts";

export async function forEachCommand(cmdDir: string, callback: (command: Command) => void) {
	const commandFolders = fs.readdirSync(cmdDir);
	for (const folder of commandFolders) {
		if (folder === "commands.js") continue;
		const commandsPath = path.join(cmdDir, folder);
		const commandFiles = fs.readdirSync(commandsPath).filter((file) => file.endsWith(".js"));
		for (const file of commandFiles) {
			const filePath = path.join(commandsPath, file);
			const command = (await import(filePath)).default as Command;
			if ("metadata" in command && "execute" in command) {
				callback(command);
			} else {
				console.warn(`[WARNING] The command at ${filePath} is missing a required "metadata" or "execute" property.`);
			}
		}
	}
}
