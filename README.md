# Voice Chat Audio Player

A Discord.js application that plays user-specified audio in a voice chat.

The application is not designed for use as a public service, as audio is shared across all voice channels the application has access to.

## Features

### Highlights

- Support for the vast majority of audio files (see [formats supported by ffmpeg](https://ffmpeg.org/general.html#File-Formats))
- Support for searching and playing YouTube content (actively maintained to address breaking changes in YouTube)
- Queue to store/play multiple requests or playlist items successively

### Quality-of-life / performance

- Joins the active voice call automatically when an audio request is submitted
- On-the-fly audio streaming for quick startup time and minimal concern for disk space
- Displays title and artist of currently playing audio request in client user status
- Average volume across requests is normalized using ReplayGain/YouTube loudness metadata
- Command to pause/unpause current request
- Command to skip current request
- Command to clear request queue
- Leaves empty voice channels automatically to conserve resources

## Setup

1. Create a new Discord application with a bot user. More detailed instructions can be found in the [Discord developer documentation](https://docs.discord.com/developers/quick-start/getting-started#step-1-creating-an-app). The application needs the guild installation context, the bot scope, and the following permissions (all set in the Installation tab in the application settings):
    - Connect
    - Send Messages
    - Speak
    - Use Slash Commands
    - Use Voice Activity
    - View Channels
2. Store the bot's token in a new file named `.env` in the project root:

    ```
    TOKEN=replace_with_your_token
    ```

3. Set up your config file(s).
    - In your production environment, create a copy of `config/default-example.js` and rename it to `default.js`. Change its `clientId` property to the client ID of your Discord application, and change the other config properties as desired.
    - (optional) If you have a testing environment, also create a copy of `config/test-example.js` and rename it to `test.js`. This will require creating an additional Discord application for testing and replacing the value of `clientId` to that additional application.
4. Install dependencies by running `npm i` in the project root.
5. Register the command endpoints in your production application by running `npm run deploy` in the project root. (The equivalent for a testing environment is `npm run deploy-test`.)

## Run

Run the production application client with `npm start` (for a testing environment, the command is `npm run test`.)

## Dependencies

The template code provided in the official [Discord.js guide](https://discordjs.guide/) was lightly modified for the command handling structure of the application.

The examples provided by the `googlevideo` and `bgutils-js` npm packages were lightly modified to provide working YouTube playback (see `bot/util/getStream.ts`.)

See package.json for a full list of npm packages used.
