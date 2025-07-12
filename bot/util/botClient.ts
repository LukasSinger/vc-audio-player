import { type Client } from "discord.js";

let client: Client;

export const set = (botClient: Client) => {
	client = botClient;
};

export const get = () => {
	return client;
};
