# ffmpegchef

**The ffmpeg command you actually need.**

[![ffmpegchef](docs/screenshot.png)](https://eslam-tohamy2026.github.io/ffmpegchef/)

- **Live demo:** https://eslam-tohamy2026.github.io/ffmpegchef/
- **Offline by design:** one HTML page, no network calls (`connect-src 'none'`), no dependencies
- **Also a CLI:** zero-dependency Node, prints the same command

ffmpeg can do anything and explains nothing. Every job here is one you have actually needed: get a reel under WhatsApp's 16 MB, cut a section, make it 9:16, pull the audio out, burn subtitles, normalise the volume, make a GIF that does not look like mud. Pick the job, fill three fields, get a command that is correct, quoted for your shell, and explained line by line.

## What is new in 2.0

Version 2.0 fixes real bugs found by running every v1 command against ffmpeg 8.1.2 — not by reading the code:

- **Subtitles actually work now.** The v1 `subs` recipe emitted a command that ffmpeg refused to parse at all: the commas in the style list split the filter apart. They are escaped now, and the recipe warns you about the one case nobody can fix — a `:` or apostrophe in the subtitle file name, which ffmpeg's subtitles filter cannot open even when escaped.
- **Concat actually joins clips now.** v1 passed both your input file *and* the list file to ffmpeg, and ffmpeg silently used the input and ignored the list. The list file is the only input now.
- **Speed works on silent video.** v1 always asked for an audio stream, so a video with no audio track failed the whole command. There is a switch for it now.
- **Loudness stops returning 96 kHz audio.** `loudnorm` resamples internally to 192 kHz, and v1 let that leak into the output. The sample rate is pinned to 48 kHz, with a real audio codec — and there is a proper two-pass measured mode.
- **Compress maths that lands under the limit.** v1 measured megabytes as MiB and kept nothing back for the container, so a "16 MB" file could come out over 16 MB. v2 uses decimal megabytes and holds back 5% for container overhead.
- **Commands never overwrite your files.** Every command starts with `-n`: if the output already exists, ffmpeg stops instead of silently replacing it.
- **Four new recipes** (inspect, convert, watermark, remux), **PowerShell quoting**, a **blurred-background** vertical mode, and a **package.json** so `npm test` works.

See [CHANGELOG.md](CHANGELOG.md) for the full list.

## Recipes

| Recipe | What it builds |
| --- | --- |
| **compress** | bitrate maths from a target size and clip length, with `-maxrate`, `-bufsize`, `yuv420p` and `+faststart` |
| **convert** | web-ready H.264 MP4: CRF quality, even dimensions, fast start |
| **probe** | `ffprobe` first: codec, size, duration, frame rate, before you touch anything |
| **audio** | MP3, M4A/AAC, WAV, Opus or FLAC extraction at a chosen bitrate |
| **trim** | frame-accurate re-encode, or instant stream copy with the keyframe caveat stated |
| **vertical** | 9:16 for Reels, TikTok and Shorts: crop to fill, pad with bars, or blurred background |
| **gif** | two-pass palettegen/paletteuse, which is the only way a GIF looks right |
| **subs** | burn an SRT into the picture with a real style |
| **loudness** | loudnorm to -14 LUFS — quick one-pass, or accurate two-pass with measured values |
| **speed** | setpts plus atempo chains that stay legal above 2x and below 0.5x |
| **thumb** | one frame as a high-quality JPEG |
| **watermark** | a corner logo, scaled and placed, that also works on silent video |
| **remux** | change the container (MP4/MKV/MOV) without re-encoding anything |
| **concat** | join clips from a list file |

Every recipe returns three things: the command, **why** (the maths and the reasoning), and **careful** (the trap: keyframe cuts, cropped faces, single-pass loudness, a subtitle file name ffmpeg cannot open).

![Loudness, two-pass mode](docs/screenshot-loudness.png)

## Shell safety

Paths with spaces and apostrophes are quoted for the shell you pick — bash or PowerShell. Filter graphs that contain `;`, `[` or `]` are quoted too, because an unquoted `[0:v]setpts=0.5*PTS[v]` gets eaten by bash. What you copy is what runs. On Windows, use the PowerShell switch in the page, or `--shell powershell` in the CLI.

## The CLI

```bash
node cli.js --list
node cli.js --recipe compress --in "my reel.mp4" --set target=16 --set duration=45
node cli.js --recipe vertical --in a.mov --set mode=blur --json
node cli.js --recipe gif --in clip.mp4 --set fps=15 --set width=640
node cli.js --recipe loudness --set mode=accurate
node cli.js --recipe concat --set list=list.txt
node cli.js --recipe convert --in clip.mov --set crf=18 --shell powershell
```

`--json` returns `{command, commands, args, notes, warnings, output, shell}` for scripting. Multi-step recipes (loudness in accurate mode) print numbered steps; `--json` carries them in `commands`.

## Use it as a library

```js
const C = require('./app.js');
C.build('compress', { input: 'a.mp4', target: 16, duration: 60, audio: 128 }).command;
C.build('loudness', { input: 'a.mp4', mode: 'accurate' }).commands;  // [measure, apply]
C.build('convert', { input: 'a.mov' }, { shell: 'powershell' }).command;
C.qarg('[0:v]setpts=0.5*PTS[v]');   // shell-safe quoting
C.parseTime('01:30');               // 90
```

## Installing ffmpeg

ffmpegchef writes commands; it does not run ffmpeg. You need ffmpeg 5.x or later on your machine:

```bash
brew install ffmpeg            # macOS
sudo apt install ffmpeg        # Ubuntu / Debian
choco install ffmpeg           # Windows (Chocolatey)
```

Or download a build from [ffmpeg.org/download.html](https://ffmpeg.org/download.html). Check with `ffmpeg -version`.

## How it compares

- **[ffmprovisr](https://amiaopensource.github.io/ffmprovisr/)** is the encyclopaedia: a hundred-plus recipes with a flag-by-flag breakdown, aimed at archivists. ffmpegchef is the opposite bet — fourteen jobs, each with the trap spelled out, plus a CLI. If your job is not one of the fourteen, ffmprovisr is where to look.
- **The [ffmpeg documentation](https://ffmpeg.org/documentation.html)** is the reference. ffmpegchef does not replace it; it saves you from reading it for the jobs you do every week.
- **Cheat sheets** give you a command to paste. ffmpegchef gives you the command, the maths behind it, and the reason it will fail on your file — and it quotes the command so the shell does not eat it.

## Tests

```bash
npm test        # or: node test.js
```

33 tests: quoting for bash and PowerShell, the compress bitrate maths against the expected number, every audio format, trim copy vs re-encode and its time validation, crop/pad/blur filters, the GIF palette chain, the fixed subtitles escaping and its unfixable file names, quick vs two-pass loudness, atempo splitting at 3x and 0.25x, speed on silent video, watermark mapping, remux containers, the fixed concat command, every recipe producing a valid command, and the CLI including exit codes for unknown recipes and shells.

Beyond the unit tests, every generated command was run against real media with ffmpeg 8.1.2 and its output checked with ffprobe — including the two-pass loudness flow, which measured **-14.01 LUFS** against a -14 target.

## Limits, said plainly

- It writes the command, it does not run ffmpeg. You need ffmpeg installed.
- A subtitle file whose name contains `:` or an apostrophe cannot be burned in by ffmpeg at all — no escaping fixes it. The tool tells you to rename the file instead of handing you a command that fails. (Verified against ffmpeg 8.1.2.)
- Single-pass loudnorm is approximate; the tool says so and offers the two-pass route.
- It assumes a modern ffmpeg (5.x or later) with libx264, libmp3lame and libopus. Hardware encoders (nvenc, videotoolbox) are not in the recipes yet.
- Commands use `-n`, so they refuse to overwrite an existing output file. Delete it or pick a new name.

## License

MIT.
