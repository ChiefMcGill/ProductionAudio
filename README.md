# Production Audio

A static, offline-capable live production soundboard built with HTML, CSS, JavaScript, and the Web Audio API.

## Add Audio

1. Upload MP3 files to `audio/bgm/` or `audio/sfx/`.
2. Add an entry to `audio-library.json` using a stable ID.
3. Reload the app and use **Offline Management** to download the files.

Example:

```json
{
  "bgm": [
    { "id": "bgm-001", "title": "Opening Atmosphere", "file": "audio/bgm/opening-atmosphere.mp3" }
  ],
  "sfx": [
    { "id": "sfx-001", "title": "Door Knock", "file": "audio/sfx/door-knock.mp3" }
  ]
}
```

Renaming a file does not reset settings as long as the ID remains unchanged.

## Play on Radio

Use the 📻 button beside the audio control to fade the radio effect on or off for background music. Long-press (or right-click) the button to adjust the BGM level, effect amount, static, muffle, mid EQ, and shared fade duration. Changes to the sound controls are previewed live and saved with **Done**.
