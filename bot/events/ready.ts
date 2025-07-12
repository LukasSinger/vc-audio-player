import { type Client, Events } from "discord.js";
import * as botClient from "../util/botClient.ts";
import * as customStatus from "../util/customStatus.ts";

export default {
	name: Events.ClientReady,
	once: true,
	execute(client: Client) {
		console.log("Jason Momoa, I'm coming for you.");
		botClient.set(client);
		customStatus.showEmpty();
	}
};
