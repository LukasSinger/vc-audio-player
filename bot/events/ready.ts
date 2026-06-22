import { type Client, Events } from "discord.js";
import * as config from "config";
import * as botClient from "../util/botClient.ts";
import * as customStatus from "../util/customStatus.ts";

export default {
	name: Events.ClientReady,
	once: true,
	execute(client: Client) {
		console.log(config.default.get("readyMsg"));
		botClient.set(client);
		customStatus.showEmpty();
	}
};
