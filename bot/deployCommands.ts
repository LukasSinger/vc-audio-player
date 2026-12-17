import path from "path";
import { REST, type RESTPostAPIChatInputApplicationCommandsJSONBody, Routes } from "discord.js";
import * as config from "config";
import dotenv from "dotenv";
import { forEachCommand } from "./util/forEachCommand.ts";

dotenv.config({ quiet: true });

if (!process.env.TOKEN) {
	console.error("[ERROR] Could not find a value for TOKEN in a .env file.");
} else {
	const commands: RESTPostAPIChatInputApplicationCommandsJSONBody[] = [];
	await forEachCommand(path.join(import.meta.dirname, "commands"), (command) => commands.push(command.metadata.toJSON()));

	const rest = new REST().setToken(process.env.TOKEN);
	(async () => {
		try {
			console.log(`Started refreshing ${commands.length} application (/) commands.`);
			const data = await rest.put(Routes.applicationCommands(config.default.get("clientId")), { body: commands });

			// @ts-expect-error (script should error if PUT response is invalid)
			console.log(`Successfully reloaded ${data.length} application (/) commands.`);
		} catch (error) {
			console.error(error);
		}
	})();
}
