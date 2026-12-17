import fs from "node:fs";
import path from "node:path";
import { Client, GatewayIntentBits } from "discord.js";
import * as dotenv from "dotenv";
import { initCommands } from "./commands/commands.ts";

dotenv.config({ quiet: true });

const client = new Client({
	intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildVoiceStates]
});

// Build command index
await initCommands();

// Register event handlers
const eventsPath = path.join(import.meta.dirname, "events");
const eventFiles = fs.readdirSync(eventsPath).filter((file) => file.endsWith(".js"));
for (const file of eventFiles) {
	const filePath = path.join(eventsPath, file);
	const event = (await import(filePath)).default;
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
