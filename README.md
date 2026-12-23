# Astra Sky

Explore your Markdown notes as stars on a glass planet in Obsidian. Select a star to open its note, follow a link through the planet, or visit the core to see your note count. Folders form clusters and the strands between them reflect links in your vault.

[Try the sample planet](https://astra-sky.magneticblimp18.chatgpt.site/) · [Download releases](https://github.com/aduritespirit/astra-sky/releases) · [Report a problem](https://github.com/aduritespirit/astra-sky/issues)

## Requirements

Astra Sky runs on Obsidian desktop 1.7.2 or later with WebGL 2 available. Graphics performance depends on the device and vault size. Video export also requires a supported WebCodecs or MediaRecorder encoder.

## Install from GitHub

1. Download `main.js`, `manifest.json`, and `styles.css` from the same [release](https://github.com/aduritespirit/astra-sky/releases/latest).
2. Close Obsidian and put all three files directly in `.obsidian/plugins/astra-sky-claude/` inside the vault. Create the folder if necessary. If updating, keep your existing `data.json`.
3. Reopen Obsidian. Review the plugin code and enable **Astra Sky** under **Settings → Community plugins**.
4. Choose **Astra Sky: Open** from the command palette or click the sparkles icon in the ribbon.

## Explore the planet

Drag to turn the planet and scroll to zoom. Click a note star to open the file. Shift-click a note to explore its connections, then choose a linked note to move to it. Use the sliders icon to change the palette, glass effect, star size, glow, and spin.

With the view focused, use these shortcuts.

| Key | Action |
| --- | --- |
| L | Explore connections |
| C | Visit the core or return to the surface |
| F | Toggle full screen |
| Space | Replay the opening |
| V | Play the 15-second tour |
| R | Record a tour in the vault |
| Esc | Cancel recording or leave the current selection |

## Data and privacy

The visualization uses note names, paths, and links resolved by Obsidian. It does not read note bodies or edit notes. It saves settings and layout data in the plugin's `data.json`. Recording creates a new WebM file in the vault's `attachments` folder if it exists, otherwise in the vault root. Check the video before sharing it because the note count and graph structure can be visible.

The plugin works offline without accounts, telemetry, or external services. The sample website uses a fictional graph. When reporting a bug, include your Obsidian version, operating system and reproduction steps. Omit private notes, settings and vault paths.

## Source and license

The readable JavaScript source and embedded WebGL shaders are in `main.js`. There is no build step. To develop locally, copy the three release files into a test vault and reload the plugin.

Maintained by [aduritespirit](https://github.com/aduritespirit). Developed with assistance from Claude and ChatGPT. This independent project is unaffiliated with Obsidian and Anthropic.

[MIT license](LICENSE). Third-party names and marks belong to their respective owners.
