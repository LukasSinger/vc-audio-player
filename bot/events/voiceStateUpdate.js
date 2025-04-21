const { Events } = require("discord.js");
const { getVoiceConnection } = require("@discordjs/voice");
const queue = require("audioQueue");
const joinVoice = require("joinVoice");
const player = require("audioPlayer");
const config = require("config");

module.exports = {
	name: Events.VoiceStateUpdate,
	async execute(oldState, newState) {
		if (getVoiceConnection(newState.guild.id) == undefined) {
			if (newState.channel?.members.size > 0 && (queue.size() > 0 || player.checkPlayable())) {
				joinVoice(newState.channel);
			}
		} else {
			const connection = getVoiceConnection(newState.guild.id);
			const cid = connection.joinConfig.channelId;
			const channel = await newState.client.channels.fetch(cid);
			if (newState.member.id != config.get("clientId") && channel.members.size == 1 && cid == oldState.channel.id) {
				// Disconnect if the bot is the only one left
				connection.destroy();
			}
		}
	}
};
