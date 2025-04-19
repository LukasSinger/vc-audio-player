const { ActivityType, Events } = require("discord.js");

module.exports = {
	name: Events.ClientReady,
	once: true,
	execute(client) {
		console.log("Jason Momoa, I'm coming for you.");
		client.user.setActivity({
			name: "-",
			state: "No items in queue",
			type: ActivityType.Custom
		});
	}
};
