import { ActivityType } from "discord.js";
import * as queue from "./audioQueue.ts";
import * as client from "./botClient.ts";

export const showEmpty = () => {
	client.get().user?.setActivity({
		name: "-",
		state: "Nothing in queue",
		type: ActivityType.Custom
	});
};

export const showQueued = () => {
	if (queue.size() == 1) {
		client.get().user?.setActivity({
			name: "-",
			state: "Queued: " + queue.toString(queue.get()[0]),
			type: ActivityType.Custom
		});
	} else {
		client.get().user?.setActivity({
			name: "-",
			state: queue.size() + " items in queue",
			type: ActivityType.Custom
		});
	}
};

export const showLoading = () => {
	client.get().user?.setActivity({
		name: "-",
		state: "Loading next in queue...",
		type: ActivityType.Custom
	});
};

export const showPlaying = () => {
	client.get().user?.setActivity({
		name: "-",
		state: queue.toString(queue.getPlaying()) || "-",
		type: ActivityType.Custom
	});
};

export const showPaused = () => {
	client.get().user?.setActivity({
		name: "-",
		state: "⏸️  " + queue.toString(queue.getPlaying()),
		type: ActivityType.Custom
	});
};
