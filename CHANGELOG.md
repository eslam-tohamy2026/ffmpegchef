# Changelog

## 2.0.0 — 2026-11-28

A correctness release. Every v1 command was run against real media with
ffmpeg 8.1.2, and the fixes below come from what actually failed — not from
reading the code.

### Fixed

- **subs: the recipe never worked.** The commas in `force_style` split the
  filter graph, so ffmpeg refused the command outright. Commas are escaped
  (`\,`) now. Also discovered and documented: a `:` or apostrophe in the
  subtitle file name cannot be opened by ffmpeg's subtitles filter in any
  form (tested at the argv level, so it is not a quoting problem). The
  recipe now warns and tells you to rename the file instead of emitting a
  doomed command.
- **concat: the list was ignored.** v1 passed `-i input.mp4` *and* the list
  file; ffmpeg silently used the input and produced a single-clip file.
  The list file is now the only input, and a list path with spaces is
  quoted exactly once (v1 double-quoted it).
- **speed: failed on silent video.** v1 always referenced `[0:a]`, so a
  video with no audio track errored out. New "source has an audio track"
  switch builds a video-only command instead.
- **loudness: returned 96 kHz audio.** `loudnorm` resamples internally to
  192 kHz and v1 let that leak into the output. The sample rate is pinned
  to 48 kHz, the audio codec is now explicit (`-c:a aac -b:a 192k`).
- **compress: could land over the size limit.** v1 measured megabytes as
  MiB and kept nothing back for the container. v2 uses decimal megabytes
  and holds back 5% for container overhead.
- **trim (copy):** the start can land a GOP early and the first frames can
  freeze — the warning now says that plainly instead of only mentioning
  keyframes in passing.

### Added

- Four recipes: **probe** (ffprobe first), **convert** (web-ready H.264
  MP4 with CRF and even dimensions), **watermark** (corner logo, works on
  silent video via optional audio mapping), **remux** (lossless container
  change).
- **Loudness two-pass mode**: step 1 measures and prints JSON, step 2
  applies the measured values with `linear=true`. Verified end to end:
  output measured -14.01 LUFS against a -14 target.
- **PowerShell quoting** in the page and the CLI (`--shell powershell`).
- **Blurred-background vertical mode** alongside crop and pad.
- **FLAC** audio extraction; **duration** setting for GIFs.
- **Trim time validation**: unreadable times and end-before-start now warn.
- `-n` on every ffmpeg command: outputs are never silently overwritten.
- `-pix_fmt yuv420p` and `-movflags +faststart` on the re-encode recipes
  that were missing them.
- `package.json` (`npm test`, `ffmpegchef` bin), `CHANGELOG.md`.

### Changed

- Version 2.0.0: the concat command shape, the compress maths, the
  loudness output and the `-n` prefix are all breaking changes to
  previously generated commands — for the better, but breaking.
- `build()` returns a `commands` array (one entry for most recipes, two
  for two-pass loudness) and accepts `{ shell: 'bash' | 'powershell' }`.
  `command` is still the first/primary command.

## 1.0.0 — 2026-11-28

- Initial release: 10 recipes (compress, audio, trim, vertical, gif, subs,
  loudness, speed, thumb, concat), offline single-page app, zero-dependency
  Node CLI, shell-safe quoting, 13 tests.
