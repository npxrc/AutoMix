# AutoMix

_A simple node.js based app that analyzes and mixes songs like Apple AutoMix and Spotify Mix_

## Prerequisites

- npm
- node.js
- python 3.11
    - I chose 3.11 since it worked best with the packages I wanted to use originally

## Setup

Most of the app relies on you having a YouTube Search API key and an Apple Music Account. I don't really plan to add Spotify Support since their lyrics are worse but we'll see.

### YouTube Search API Key

Why? I'm assuming you probably don't have another way to get a ton of MP3 files in a totally legal manner, so this is the best you're going to get.

1. Sign into your Google Account
2. Navigate to the [Google Cloud Console](https://console.cloud.google.com/)
3. Create a new project by clicking the project picker at the top left and clicking "New Project"
4. Give it a name, project ID, and parent resource, and click Create Project
5. After the project's creation finishes, either choose the projct from the project picker or go to Notifications > The newest one for your project creation > Select Project
6. Open the navigation pane on the left side and click APIs and Services
7. You should be on a page "Enabled APIs and Services". Now click "Enable APIs and Services" at the top middle.
8. Search for "YouTube Data API v3", click it, and click "Enable."
9. You'll see a big banner at the top that says "To call this API from your own applications, you may need to create credentials." Click "Create credentials" on the right side.
10. Ensure "YouTube Data API v3" is selected as the API, and choose "Public data" (because we want to search YouTube).
11. Copy your API key

    11.1) After being returned to the "Metrics" tab, you can go back to "Credentials", click on your API key, and restrict it to an IP address or website if you want

12. By this point you should have already downloaded this app's source code. If you haven't, at least create the project directory. Then, at the root of the project, create a .env file and enter the following: `YOUTUBE_API_KEY=<your key>`

### Apple Music Key

Why? Technically the app works perfectly fine (okay it might not yet but in a future update I'll fix it) without an Apple Music key. It just looks a lot nicer if you can get the metadata like lyrics, album art, and song data.

1. Sign into the [Web Version of Apple Music](https://music.apple.com/us/)
2. After signing in, open your Dev Tools
    - Firefox and Firefox based browsers: F12 > Storage > Cookies for https://music.apple.com (left side) > media-user-token. Copy the value and enter it into your .env file as `MUSIC_USER_TOKEN=<your token>`
    - Chrome and Chromimum based browsers: F12 > Application > Cookies for https://music.apple.com (left side under Storage) > media-user-token. Copy the value and enter it into your .env file as `MUSIC_USER_TOKEN=<your token>`
3. Search for literally any song on Apple Music. It's easiest to just press enter after typing your query so your URL should be something like `https://music.apple.com/us/search?term=<your term>`.
4. Close your devtools (if it's opened already) and reopen it. Then go to Network.
5. Keeping your devtools open, reload the search page.
6. Look for the filter by "XHR" (Firefox) or "Fetch/XHR" and click it. Not strictly necessary but helps make this next step easier
7. Look for requests to amp-api\*.music.apple.com. `amp-api.music.apple.com` and `amp-api-edge.music.apple.com` are usually good ones.
8. Look under headers for the "authorization" request header. Copy its value (including the "Bearer" part) and enter it into your .env file as `MUSIC_BEARER=<your token>`

### Analysis

1. Open a terminal in ./analysis.
2. Run `python -m venv .venv`
3. Hopefully that was successful. Now run `pip install -r requirements.txt`.
4. Again, hopefully that was successful. The analysis pipeline is complete.

### FFmpeg

You can either install FFmpeg via winget (preferred) or via the website.

Winget:

1. Open your terminal
2. Run `winget install Gyan.FFmpeg`

Website:

1. Open [Gyan's FFmpeg Builds](https://www.gyan.dev/ffmpeg/builds/)
2. Find a release build and download it
3. Extract the folder and move it somewhere you'll remember; e.g. `C:\Program Files\ffmpeg`.
4. Add the folder\bin\ffmpeg.exe file to your PATH by searching for "Edit the System Environment Variables" and adding `ffmpeg` as a System Variable.

You'll have to troubleshoot on your own if you use the website because I used winget.

### Review

After downloading the source code and creating a .env file in the same directory, your folder structure should look like so:

    analysis/
    helpers/
    middleware/
    public/
    routes/
    utils/
    index.js
    package.json

In your directory, open a terminal window and run `npm i` to install all dependencies.
Finally, create the following folders and files:

    albums/
    artists/
    debug/ <-- the app will crash if this folder does not exist
    songs/

    albumMap.json
    artistMap.json
    songMap.json

In the three .json files, make the content an empty JSON object: `{}`

## Running the app

As of this first commit, the app doesn't really have an actual mixing algorithm. It's just good at getting a ton of metadata about songs. When you want to run it as a music player, though, you can use `node .` to start the server. Open `localhost:3000` in your browser. You'll be greeted with literally no songs. You can open `localhost:3000/download` and start searching for songs. This uses the Apple Music search page and the suggestions API. If you want even finer control you can look up the artist name and scroll to the artists section on the download page, and click "View Artist." For example, "Don Toliver." You can now view his entire discography, and if you find a song you like, you can click the song and download it. From there you'll just need to find a corresponding youtube video and download it. Your best bet is to download one of those lyrics accounts videos or to download their VEVO video for "explicit" (not clean) songs. You can also paste a youtube video ID (the watch?v=\<ID> part). Downloading takes about 10 seconds and analysis happens in the background and takes about 20-40 seconds. If you get an error when downloading, wait about 10-15 seconds and try again. You can then go back to the player and play your new song that was downloaded in a very legal manner.
