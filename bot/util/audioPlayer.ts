import { createAudioPlayer } from "@discordjs/voice";

export const player = createAudioPlayer();
player.on("error", (err) => console.error(err));
