const fs = require("node:fs");
const path = require("node:path");
const { Client, Collection, GatewayIntentBits } = require("discord.js");
const forEachCommand = require("forEachCommand");
require("dotenv").config();

const client = new Client({
	intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates]
});

// Build command index
client.commands = new Collection();
forEachCommand(__dirname, (command) => client.commands.set(command.metadata.name, command));

// Register event handlers
const eventsPath = path.join(__dirname, "events");
const eventFiles = fs.readdirSync(eventsPath).filter((file) => file.endsWith(".js"));
for (const file of eventFiles) {
	const filePath = path.join(eventsPath, file);
	const event = require(filePath);
	if (event.once) {
		client.once(event.name, (...args) => event.execute(...args));
	} else {
		client.on(event.name, (...args) => event.execute(...args));
	}
}

if (process.env.TOKEN) {
	client.login(process.env.TOKEN).catch((err) => console.error("[ERROR] The bot was unable to connect to Discord. " + err));
} else {
	console.error("[ERROR] Could not find a value for TOKEN in a .env file.");
}
