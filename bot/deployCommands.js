const { REST, Routes } = require("discord.js");
const config = require("config");
const forEachCommand = require("forEachCommand");
require("dotenv").config();

if (!process.env.TOKEN) {
	console.error("[ERROR] Could not find a value for TOKEN in a .env file.");
} else {
	const commands = [];
	forEachCommand(__dirname, (command) => commands.push(command.metadata.toJSON()));

	const rest = new REST().setToken(process.env.TOKEN);
	(async () => {
		try {
			console.log(`Started refreshing ${commands.length} application (/) commands.`);

			const data = await rest.put(Routes.applicationCommands(config.get("clientId")), { body: commands });

			console.log(`Successfully reloaded ${data.length} application (/) commands.`);
		} catch (error) {
			console.error(error);
		}
	})();
}
