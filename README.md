# ffmpegchef

**The ffmpeg command you actually need.**

[![ffmpegchef](docs/screenshot.png)](https://eslam-tohamy2026.github.io/ffmpegchef/)

- **Live demo:** https://eslam-tohamy2026.github.io/ffmpegchef/
- **Offline by design:** one HTML page, no network calls (`connect-src 'none'`), no dependencies
- **Also a CLI:** zero-dependency Node, prints the same command

ffmpeg can do anything and explains nothing. Every job here is one you have actually needed: get a reel under WhatsApp's 16 MB, cut a section, make it 9:16, pull the audio out, burn subtitles, normalise the volume, make a GIF that does not look like mud. Pick the job, fill three fields, get a command that is correct, quoted for bash, and explained line by line.

## Recipes

| Recipe | What it builds |
| --- | --- |
| **compress** | bitrate maths from a target size and clip length, with `-maxrate`, `-bufsize`, `yuv420p` and `+faststart` |
| **audio** | MP3, M4A/AAC, WAV or Opus extraction at a chosen bitrate |
| **trim** | frame-accurate re-encode, or instant stream copy with the keyframe caveat stated |
| **vertical** | 9:16 for Reels, TikTok and Shorts, cropped to fill or padded with bars |
| **gif** | two-pass palettegen/paletteuse, which is the only way a GIF looks right |
| **subs** | burn an SRT into the picture with a real style |
| **loudness** | loudnorm to -14 LUFS, the level platforms normalise to |
| **speed** | setpts plus atempo chains that stay legal above 2x and below 0.5x |
| **thumb** | one frame as a high-quality JPEG |
| **concat** | join clips from a list file |

Every recipe returns three things: the command, **why** (the maths and the reasoning), and **careful** (the trap: keyframe cuts, cropped faces, single-pass loudness).

## Shell safety

Paths with spaces and apostrophes are single-quoted. Filter graphs that contain `;`, `[` or `]` are quoted too, because an unquoted `[0:v]setpts=0.5*PTS[v]` gets eaten by bash. What you copy is what runs.

## The CLI

```bash
node cli.js --list
node cli.js --recipe compress --in "my reel.mp4" --set target=16 --set duration=45
node cli.js --recipe vertical --in a.mov --set mode=pad --json
node cli.js --recipe gif --in clip.mp4 --set fps=15 --set width=640
```

`--json` returns `{command, args, notes, warnings, output}` for scripting.

## Use it as a library

```js
const C = require('./app.js');
C.build('compress', { input: 'a.mp4', target: 16, duration: 60, audio: 128 }).command;
C.qarg('[0:v]setpts=0.5*PTS[v]');   // shell-safe quoting
```

## Tests

```bash
node test.js
```

13 tests: quoting of spaces, apostrophes and filter metacharacters, the compress bitrate maths against the expected number, every audio format, trim copy vs re-encode, crop and pad filters, the GIF palette chain, atempo splitting at 3x and 0.25x, every recipe producing a valid command, and the CLI including its exit code for an unknown recipe.

## Limits, said plainly

- It writes the command, it does not run ffmpeg. You need ffmpeg installed.
- Single-pass loudnorm is approximate; the tool says so and points at the two-pass route.
- It assumes a modern ffmpeg (5.x or later) with libx264, libmp3lame and libopus. Hardware encoders (nvenc, videotoolbox) are not in the recipes yet.

## License

MIT.
