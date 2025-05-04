const { Events } = require("discord.js");
const { setClient } = require("botClient");
const customStatus = require("customStatus");

module.exports = {
	name: Events.ClientReady,
	once: true,
	execute(client) {
		console.log("Jason Momoa, I'm coming for you.");
		setClient(client);
		customStatus.showEmpty();
	}
};
