# Project: Production Audio Control Web App

## 1. Project Overview

Build a lightweight, responsive, offline-capable web application designed to function as a live production audio control system.

The application will be used during church productions, theatrical performances, presentations and other live events where operators need to trigger background music (BGM) and sound effects (SFX) quickly and reliably.

The application must be hosted on **Neocities**, meaning it must operate entirely as a static website without requiring a backend server.

Audio files will be uploaded to Neocities and organised into separate directories.

The application must work on:

- iOS (Safari, iPad and iPhone)

- Android (Chrome and other Chromium-based browsers)

- Windows (Chrome, Edge and Firefox)

The primary interface will be used on a tablet, but it must adapt gracefully to desktop and mobile screens.

This is a timing-sensitive production tool. Reliability, simplicity, immediate response and intuitive operation are more important than visual decoration.

---

## 2. Technical Architecture

Use the following technologies:

- HTML5

- CSS3

- Vanilla JavaScript (ES6+)

- Web Audio API for audio playback and processing.

- Service Workers for offline functionality.

- Cache API for caching audio assets and application files.

- IndexedDB for storing application configuration and locally managed metadata.

Avoid unnecessary frameworks and dependencies.

The application must be entirely client-side.

Do not introduce:

- Backend services.

- PHP or server-side processing.

- Node.js runtime dependencies in production.

- External databases.

- External APIs.

- Third-party services required for normal operation.

The application must be deployable by uploading its static files to Neocities.

Use a modular architecture with clearly separated responsibilities.

Suggested structure:

```
/├── index.html├── manifest.json├── service-worker.js├── css/│   ├── style.css│   ├── layout.css│   └── responsive.css├── js/│   ├── app.js│   ├── audio-engine.js│   ├── audio-library.js│   ├── audio-controls.js│   ├── settings.js│   ├── offline-manager.js│   └── ui.js├── assets/│   ├── icons/│   └── images/└── audio/    ├── bgm/    └── sfx/
```

Adapt the structure where necessary, but maintain separation of concerns.

---

## 3. Audio Library

The application must support two distinct audio categories:

### A. Background Music (BGM)

Background music files are stored in:

`/audio/bgm/`

These are generally longer tracks that play underneath a production.

### B. Sound Effects (SFX)

Sound effects are stored in:

`/audio/sfx/`

These are short audio clips that must be able to play independently over background music.

### Audio Library Management

I want to be able to add new MP3 files by uploading them to the appropriate Neocities directory.

The application must have a configurable audio library.

Important consideration: Static hosting does not automatically provide directory listings or an upload API.

Therefore, implement a simple `audio-library.json` manifest that defines the available audio files.

Example:

```
{  "bgm": [    {      "id": "bgm-001",      "title": "Opening Atmosphere",      "file": "audio/bgm/opening-atmosphere.mp3"    }  ],  "sfx": [    {      "id": "sfx-001",      "title": "Door Knock",      "file": "audio/sfx/door-knock.mp3"    }  ]}
```

The application should read this manifest to populate the interface.

Make it easy to update the library by editing the JSON file.

Do not require audio files to be uploaded through the application itself.

---

## 4. Background Music Interface

The top third of the application should be dedicated to background music controls.

### Layout

Display the available BGM tracks as individual buttons/cards in a horizontally scrollable container.

The operator must be able to scroll sideways through all available tracks.

Each track should have:

- Track name.

- Play/pause status.

- Visual indication when currently playing.

- Configurable fade-in duration.

- Configurable fade-out duration.

- Configurable volume.

- Loop option.

### Playback Behaviour

Tapping a BGM button should:

1. Start the selected track immediately.

2. Fade it in using its configured fade-in duration.

3. If another BGM track is already playing, crossfade between the two tracks.

4. Never abruptly cut off the currently playing track during a normal transition.

If the currently playing track's button is pressed again:

- Fade out the track.

- Stop playback when the fade-out completes.

### Next and Previous

Provide dedicated Next and Previous buttons.

These must:

- Navigate through the BGM playlist.

- Automatically start the next/previous track.

- Always use a crossfade when changing tracks.

- Respect each track's fade settings.

Crossfading must also work when the operator manually selects another track.

### Crossfade Behaviour

Crossfading is a critical feature.

Use the Web Audio API to implement independent gain control for each playing BGM track.

When switching tracks:

- The outgoing track fades down.

- The incoming track fades up.

- Both tracks overlap during the transition.

- The transition duration must be configurable.

- The incoming and outgoing volume levels must respect their respective volume settings.

Avoid abrupt changes in audio levels.

Prevent rapid button presses from creating uncontrolled overlapping playback instances.

Provide sensible handling of repeated track selections and interrupted crossfades.

The application should have a configurable default crossfade duration.

---

## 5. Sound Effects Interface

The sound effects section should occupy the remaining screen space.

Display SFX files as individual buttons arranged in a responsive grid.

The grid should automatically adapt to the available screen width.

Each sound effect must be independently triggerable.

### Sound Effect Playback

When an SFX button is pressed:

- Play the sound immediately.

- Do not interrupt background music.

- Allow multiple different sound effects to play simultaneously.

- Allow sound effects to overlap with one another.

- Apply the individual sound effect's volume and fade settings.

### Individual SFX Settings

Pressing and holding an SFX button should open its configuration panel.

The following settings must be available:

**Volume**

- Adjustable volume (0–100%).

**Fade In**

- Configurable duration in milliseconds.

- Default: 0 ms.

**Fade Out**

- Configurable duration in milliseconds.

- Default: 0 ms.

**Loop**

- Enable/disable looping.

**Repeat Count**

- Specify how many times the effect should play.

- Include an option for unlimited repetition while looping is enabled.

- Make the distinction between total plays and additional repeats clear.

For example:

- Repeat count 1 = play once.

- Repeat count 3 = play three times in total.

- Unlimited = continue until stopped.

**Stop**

- Provide a way to stop a currently playing sound effect.

- Stopping should respect the configured fade-out duration.

Multiple instances of the same SFX should not accidentally accumulate from repeated button presses.

Provide a clear indication when an SFX is currently playing.

---

## 6. Audio Settings and Configuration

All individual track settings must persist between sessions.

Store configuration in IndexedDB or another suitable browser-side persistent storage mechanism.

Settings should include:

### BGM

- Volume.

- Fade-in duration.

- Fade-out duration.

- Loop enabled/disabled.

### SFX

- Volume.

- Fade-in duration.

- Fade-out duration.

- Loop enabled/disabled.

- Repeat count.

### Global Settings

- Default crossfade duration.

- Master volume.

- Audio playback preferences.

Settings must be associated with stable audio file IDs rather than filenames alone.

If a file is renamed but retains its ID, its settings should remain intact.

---

## 7. Press-and-Hold Interaction

Long-press interaction is important because I want the main interface to remain clean and uncluttered.

Pressing and holding any audio button should open that track's settings.

Requirements:

- Support touchscreens.

- Support mouse interaction.

- Support stylus input where available.

- Prevent long-press from triggering unwanted browser context menus.

- Normal tapping must still trigger playback.

- Do not introduce a noticeable delay before normal playback.

On desktop, also consider providing a right-click or dedicated settings icon as an alternative.

Settings should open in a clean modal or side panel.

Closing settings must not interrupt playback.

---

## 8. Offline Functionality

Offline functionality is essential.

I want to be able to prepare the application before a production and download all required audio files to the device.

### Download All Audio

Provide an Offline Management section with:

- Download all audio files.

- Download BGM only.

- Download SFX only.

- Display download progress.

- Display total downloaded size.

- Display individual download status.

- Display available cache/storage information where the browser permits.

- Verify that files were successfully cached.

### Offline Operation

Once the application and audio files have been cached:

- The application must launch without internet access.

- All audio files must play without internet access.

- Settings must remain accessible.

- All playback controls must function normally.

- No external network requests should be necessary for playback.

### Cache Management

Provide:

- Clear cached audio.

- Clear application cache.

- Re-download missing files.

- Check whether all library files are available offline.

Use versioned cache names so application updates do not unnecessarily invalidate audio files.

Handle storage quota limitations gracefully.

Do not silently claim that an audio file is available offline unless it has actually been cached and verified.

---

## 9. User Interface and Design

The design must be optimised for live production use.

Prioritise:

- Large touch targets.

- High contrast.

- Minimal visual clutter.

- Clear playback indicators.

- Fast access to audio.

- Consistent button placement.

- Minimal navigation.

### Visual Design

Use a modern, professional production-console aesthetic.

Suggested characteristics:

- Dark interface.

- Large, clearly labelled buttons.

- Distinct visual styling for BGM and SFX.

- Clear indication of active playback.

- Subtle animations for fades and playback status.

- Avoid excessive gradients, decorative animations and unnecessary visual elements.

### Responsive Layout

The layout must adapt to three main usage scenarios.

**Tablet (Primary)**

- BGM section across the top.

- SFX grid below.

- Large touch targets.

- Minimal scrolling where possible.

**Desktop**

- Make efficient use of widescreen space.

- Keep BGM and SFX controls visible simultaneously.

- Allow a larger SFX grid.

- Avoid unnecessary empty space.

**Mobile**

- Adapt the BGM section to a smaller horizontal area.

- Maintain accessible SFX buttons.

- Ensure controls remain usable in portrait and landscape orientations.

- Avoid tiny buttons and cramped settings panels.

Support both portrait and landscape orientations.

---

## 10. Audio Engine Requirements

This is one of the most important parts of the project.

Implement a dedicated audio engine using the Web Audio API.

Do not simply use independent HTML audio elements with CSS animations to simulate fades.

The engine should manage:

- AudioContext lifecycle.

- AudioBuffer loading and decoding.

- GainNode management.

- Independent BGM channels.

- Independent SFX playback instances.

- Crossfade scheduling.

- Fade-in and fade-out scheduling.

- Looping.

- Repeat counts.

- Master volume.

- Playback state.

### Performance

The application should preload audio intelligently.

For BGM:

- Ideally preload or decode tracks before they are needed.

- Avoid noticeable delays when switching between tracks.

For SFX:

- Prioritise fast triggering.

- Consider preloading frequently used effects.

- Avoid loading every large audio file into memory unnecessarily on devices with limited RAM.

Implement proper memory management and release unused AudioBuffers where appropriate.

### Audio Timing

Use AudioContext.currentTime and scheduled gain automation for fades wherever possible.

Avoid relying on JavaScript setTimeout loops to perform volume fades.

Audio transitions should be smooth and predictable.

Handle interrupted fades and rapid operator interaction safely.

---

## 11. Reliability and Error Handling

This application will be used during live productions, so failures must be handled sensibly.

Implement:

- Missing audio file detection.

- Invalid manifest handling.

- Failed audio decoding handling.

- Cache failures.

- Network disconnection handling.

- AudioContext suspension and resumption.

- Browser audio restrictions.

- Duplicate playback prevention.

- Graceful handling of rapid repeated button presses.

Display clear, unobtrusive error messages.

Do not allow a single failed audio file to prevent the rest of the application from functioning.

Provide a clear indication when the application is offline.

### Audio Initialisation

Because iOS Safari and other browsers restrict automatic audio playback:

Provide a prominent initialisation button such as:

"ENABLE AUDIO"

The operator should press this once before the production begins.

After initialisation, all audio playback should be triggered directly by operator interactions.

Do not attempt to bypass browser autoplay restrictions.

---

## 12. Installation and Deployment

The application must be installable as a Progressive Web App where supported.

Provide:

- Web app manifest.

- Appropriate application icons.

- Service Worker.

- Offline caching.

- Standalone display mode where supported.

- Theme colour.

- Application name.

It must also work when accessed directly through a normal browser without installation.

Neocities must be the only hosting requirement.

Ensure all application paths are compatible with the intended Neocities deployment URL and HTTPS hosting.

Do not assume the website is hosted at the root of a domain. Make the application base path configurable.

---

## 13. Development Phases

Do not attempt to build everything in one step.

Develop and test the application in the following phases.

### Phase 1: Core Interface and Library

- Create the application structure.

- Implement audio-library.json.

- Load and display BGM files.

- Load and display SFX files.

- Implement responsive layouts.

- Implement initial settings storage.

Deliverable: A functional interface with all audio files displayed correctly.

### Phase 2: Audio Engine

- Implement Web Audio API.

- Implement BGM playback.

- Implement crossfading.

- Implement Next and Previous.

- Implement BGM fade settings.

- Implement SFX playback and overlapping.

- Implement looping and repeat counts.

Deliverable: A fully functional audio control system.

### Phase 3: Settings and Interaction

- Implement long-press detection.

- Build settings panels.

- Implement persistent settings.

- Implement playback indicators.

- Implement stop controls.

Deliverable: A fully configurable production soundboard.

### Phase 4: Offline Functionality

- Implement Service Worker.

- Implement application caching.

- Implement audio pre-download.

- Implement offline verification.

- Implement cache management.

- Test offline operation.

Deliverable: Fully functional offline-capable application.

### Phase 5: Testing and Refinement

Test on:

- iPadOS Safari.

- Android Chrome.

- Windows Chrome.

- Windows Edge.

Test scenarios:

1. Start BGM.

2. Switch between BGM tracks.

3. Rapidly switch between several tracks.

4. Pause BGM with a fade-out.

5. Trigger multiple SFX simultaneously.

6. Trigger an SFX while BGM is playing.

7. Repeat an SFX three times.

8. Stop an SFX during playback.

9. Change settings and reload the application.

10. Download all audio and disconnect from the internet.

11. Restart the browser while offline.

12. Verify that all audio remains accessible.

Document any platform-specific limitations.

---

## 14. Development Rules

Follow these rules throughout development:

1. Write clean, maintainable and well-commented code.

2. Use descriptive variable and function names.

3. Separate audio processing from UI logic.

4. Avoid unnecessary dependencies.

5. Avoid hardcoding audio filenames in JavaScript.

6. Use stable IDs for audio files.

7. Handle errors rather than silently failing.

8. Keep the interface responsive.

9. Ensure accessibility and keyboard support.

10. Never compromise audio reliability for visual effects.

Do not skip testing.

Do not assume a feature works simply because it has been implemented.

When completing each development phase:

- Explain what was implemented.

- Identify files created or modified.

- Explain how the implementation works.

- Provide testing instructions.

- Identify known limitations.

- Wait for approval before moving to the next major phase.

---

## 15. Important Initial Instructions to the AI Agent

Before writing code:

1. Review the entire specification.

2. Identify potential technical limitations, particularly concerning iOS Safari, offline audio caching, Neocities hosting and Web Audio API behaviour.

3. Identify any architectural problems that could cause reliability issues during a live production.

4. Propose the final application architecture.

5. Explain how audio files will be managed and added to the library.

6. Explain how crossfading and overlapping SFX will be implemented.

7. Explain how offline operation will be guaranteed and verified.

8. Identify any features that may behave differently between iOS, Android and Windows.

**Do not start implementing the application until the architecture has been presented and reviewed.**

The ultimate objective is a dependable, easy-to-use production soundboard that can be prepared before an event, run entirely offline and operated by someone who needs to trigger audio at precisely the right moment.
