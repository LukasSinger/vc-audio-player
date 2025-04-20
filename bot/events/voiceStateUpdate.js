const { Events } = require("discord.js");
const { joinVoiceChannel, getVoiceConnection } = require("@discordjs/voice");

module.exports = {
	name: Events.VoiceStateUpdate,
	async execute(oldState, newState) {
		if (getVoiceConnection(newState.guild.id) == undefined) {
			if (newState.channel?.members.size > 0) {
				const connection = joinVoiceChannel({
					channelId: newState.channel.id,
					guildId: newState.channel.guild.id,
					adapterCreator: newState.channel.guild.voiceAdapterCreator
				});
			}
		} else {
			const connection = getVoiceConnection(newState.guild.id);
			const cid = connection.joinConfig.channelId;
			const channel = await newState.client.channels.fetch(cid);
			if (channel.members.size == 1 && cid == oldState.channel.id) {
				// Disconnect if the bot is the only one left
				connection.destroy();
			}
		}
	}
};
