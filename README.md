# Vault Word Punch Card

Vault Word Punch Card is an Obsidian plugin for people who want a more motivating writing ritual inside their vault. It scans every Markdown file, counts effective words, calculates today's writing increment, and renders a daily punch-card panel.

## Features

- Counts effective words across all `.md` files in the vault.
- Cleans non-writing noise before counting, including frontmatter, code blocks, inline code, image embeds, URLs, tags, and Markdown or Obsidian link syntax.
- Tracks daily effective increment from the day's starting total.
- Keeps today's best increment, so deleting or reorganizing notes does not punish a completed writing session.
- Shows a status bar summary: today's increment and vault total.
- Provides a polished punch-card view with goal progress, streak, total words, file count, and recent 21-day activity.
- Lets users edit the daily goal directly in the panel.

## Manual Installation

1. Create this folder in your vault:

   ```text
   <vault>/.obsidian/plugins/vault-word-punch-card/
   ```

2. Copy these files into that folder:

   ```text
   manifest.json
   main.js
   styles.css
   ```

3. Restart Obsidian or reload community plugins.
4. Open `Settings -> Community plugins -> Installed plugins`.
5. Enable `Vault Word Punch Card`.

If the plugin does not appear immediately, restart Obsidian. Obsidian only refreshes locally installed plugin manifests after a reload.

## Development

This repository intentionally keeps the runtime simple. The plugin source is plain JavaScript in `src/main.js`, and the release-ready file lives at `main.js`.

```bash
npm install
npm run check
npm run build
npm run release:check
```

The `build` script copies `src/main.js` to `main.js`, which is the file Obsidian loads.

## Release Checklist

Attach these files to each GitHub release:

```text
manifest.json
main.js
styles.css
```

Keep `manifest.json`, `package.json`, and `versions.json` on the same version.

This repository includes a GitHub Actions workflow. Push a version tag such as `v1.0.0`, and the workflow will run the release check and upload the three required plugin files.

## Community Plugin Listing

Publishing this repository on GitHub does not automatically make it appear in Obsidian's public community plugin browser. To appear there, submit the plugin to the official Obsidian community plugin registry after the GitHub repository has a working release.

## Counting Rule

Chinese/Japanese/Korean ideographs are counted character by character. Latin words and numbers are counted as tokens. Markdown syntax and common Obsidian non-content syntax are removed before counting so the result is closer to actual writing output.

## License

MIT
