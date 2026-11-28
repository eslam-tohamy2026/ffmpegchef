/* ffmpegchef - builds correct ffmpeg commands for the jobs people actually do. Zero dependencies. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Ffmpegchef = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var VERSION = '2.0.0';

  var SAFE = /^[A-Za-z0-9_@%+=:,./-]+$/;

  /* Shell-quote one word. bash: 'single quotes', with ' escaped as '\''.
     powershell: 'single quotes' too, with ' doubled to ''. Anything in the
     safe set is left bare in both shells. */
  function q(s, shell) {
    s = String(s == null ? '' : s);
    if (s === '') return "''";
    if (SAFE.test(s)) return s;
    if (shell === 'powershell') return "'" + s.replace(/'/g, "''") + "'";
    return "'" + s.replace(/'/g, "'\\''") + "'";
  }

  function qarg(s, shell) {
    return q(s, shell);
  }

  function num(v, fallback) {
    var n = Number(v);
    return isFinite(n) && n !== 0 ? n : fallback;
  }

  /* Parse 'hh:mm:ss', 'mm:ss' or plain seconds into seconds. NaN when unreadable. */
  function parseTime(s) {
    if (s == null) return NaN;
    s = String(s).trim();
    if (/^\d+(\.\d+)?$/.test(s)) return Number(s);
    var parts = s.split(':');
    if (parts.length < 2 || parts.length > 3) return NaN;
    var total = 0;
    for (var i = 0; i < parts.length; i++) {
      if (!/^\d+(\.\d+)?$/.test(parts[i])) return NaN;
      total = total * 60 + Number(parts[i]);
    }
    return total;
  }

  /* Escape a value inside a filter argument: backslash first, then the
     characters libavfilter treats as syntax (: , ' ; [ ]). Without this a
     subtitle path with a colon, or a style list with commas, breaks the
     filter graph entirely. */
  function escapeFilter(s) {
    return String(s == null ? '' : s)
      .replace(/\\/g, '\\\\')
      .replace(/'/g, "\\'")
      .replace(/:/g, '\\:')
      .replace(/,/g, '\\,')
      .replace(/;/g, '\\;')
      .replace(/\[/g, '\\[')
      .replace(/\]/g, '\\]');
  }

  function atempoChain(factor) {
    var parts = [];
    var f = factor;
    while (f > 2) { parts.push('atempo=2.0'); f = f / 2; }
    while (f < 0.5) { parts.push('atempo=0.5'); f = f / 0.5; }
    parts.push('atempo=' + Number(f.toFixed(4)));
    return parts.join(',');
  }

  /* Assemble one ffmpeg/ffprobe command line from parts. `out` may be null
     (a step that writes to null, e.g. a loudness measurement pass). */
  function assemble(tool, inputs, args, out, shell) {
    var bits = [tool];
    if (tool === 'ffmpeg') bits.push('-n');
    inputs.forEach(function (inp) {
      (inp.pre || []).forEach(function (p) { bits.push(qarg(p, shell)); });
      bits.push('-i', q(inp.file, shell));
    });
    args.forEach(function (a) { bits.push(qarg(a, shell)); });
    if (out) bits.push(q(out, shell));
    return bits.join(' ');
  }

  var RECIPES = [
    {
      id: 'compress',
      label: 'Shrink a video to a size limit',
      hint: 'WhatsApp is 16 MB, email is often 10 MB, Telegram is 2 GB',
      fields: [
        { k: 'target', label: 'Target size (MB)', type: 'number', def: 16, min: 1 },
        { k: 'duration', label: 'Clip length (seconds)', type: 'number', def: 60, min: 1 },
        { k: 'audio', label: 'Audio bitrate (kbps)', type: 'number', def: 128, min: 32 }
      ],
      build: function (v) {
        var mb = num(v.target, 16), secs = num(v.duration, 60), ab = num(v.audio, 128);
        /* Decimal megabytes: a "16 MB" limit means 16,000,000 bytes, not
           16 MiB. 5% is held back for the container, or the file lands over
           the limit even when the maths looks right. */
        var totalKbps = (mb * 8000) / secs;
        var videoKbps = Math.max(200, Math.round(totalKbps * 0.95 - ab));
        var notes = ['About ' + Math.round(totalKbps) + ' kbps in total for ' + mb + ' MB over ' + secs + ' s (decimal MB, 5% held back for the container). ' + ab + ' kbps goes to audio, so video gets ' + videoKbps + ' kbps.'];
        var warnings = [];
        if (videoKbps < 500) warnings.push('Under 500 kbps for video: expect visible blocking in motion. Trim the clip or accept a larger file.');
        return {
          args: ['-c:v', 'libx264', '-preset', 'slow', '-b:v', videoKbps + 'k', '-maxrate', Math.round(videoKbps * 1.2) + 'k',
            '-bufsize', Math.round(videoKbps * 2) + 'k', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', ab + 'k',
            '-movflags', '+faststart'],
          notes: notes, warnings: warnings, out: 'small.mp4'
        };
      }
    },
    {
      id: 'convert',
      label: 'Convert to a web-ready MP4',
      hint: 'H.264 that plays everywhere, with fast start',
      fields: [
        { k: 'crf', label: 'Quality (CRF, lower is better)', type: 'select', options: [['18', '18 — high'], ['20', '20 — balanced'], ['23', '23 — smaller file']], def: '20' },
        { k: 'preset', label: 'Preset (slower is better)', type: 'select', options: [['fast', 'fast'], ['medium', 'medium'], ['slow', 'slow']], def: 'medium' },
        { k: 'height', label: 'Resize to height', type: 'select', options: [['0', 'Keep original size'], ['720', '720p'], ['1080', '1080p']], def: '0' }
      ],
      build: function (v) {
        var crf = String(num(v.crf, 20)), preset = v.preset || 'medium';
        var h = num(v.height, 0);
        var filter = h > 0 ? 'scale=-2:' + h : 'scale=trunc(iw/2)*2:trunc(ih/2)*2';
        return {
          args: ['-vf', filter, '-c:v', 'libx264', '-preset', preset, '-crf', crf,
            '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart'],
          notes: ['CRF ' + crf + ' holds a steady quality instead of chasing a bitrate, so simple scenes stay small and busy ones get the bits they need.' +
            (h > 0 ? ' Scaled to ' + h + 'p height; the width follows the aspect ratio and stays even, which H.264 requires.' : ' No resize: the scale filter only forces even dimensions, which H.264 requires.')],
          warnings: [], out: 'converted.mp4'
        };
      }
    },
    {
      id: 'probe',
      label: 'Inspect a file before touching it',
      hint: 'Codec, size, duration, frame rate — the facts first',
      fields: [],
      build: function () {
        return {
          tool: 'ffprobe',
          args: ['-v', 'error',
            '-show_entries', 'format=duration,size,bit_rate',
            '-show_entries', 'stream=codec_type,codec_name,width,height,r_frame_rate,sample_rate,channels',
            '-of', 'default=noprint_wrappers=1'],
          notes: ['Run this before any transcode, cut or filter. Most ffmpeg failures come from assuming things about the file — the wrong codec, variable frame rate, no audio track — that ten seconds of probing would have shown.'],
          warnings: [], out: null
        };
      }
    },
    {
      id: 'audio',
      label: 'Pull the audio out',
      hint: 'MP3 for everywhere, M4A for Apple, WAV for editing',
      fields: [
        { k: 'format', label: 'Format', type: 'select', options: [['mp3', 'MP3'], ['m4a', 'M4A (AAC)'], ['wav', 'WAV'], ['opus', 'Opus'], ['flac', 'FLAC (lossless)']], def: 'mp3' },
        { k: 'bitrate', label: 'Bitrate (kbps)', type: 'number', def: 192, min: 64 }
      ],
      build: function (v) {
        var f = v.format || 'mp3', br = num(v.bitrate, 192);
        if (f === 'wav') return { args: ['-vn', '-c:a', 'pcm_s16le', '-ar', '48000'], notes: ['WAV is uncompressed: roughly 5.5 MB per minute at 48 kHz stereo.'], warnings: [], out: 'audio.wav' };
        if (f === 'flac') return { args: ['-vn', '-c:a', 'flac'], notes: ['FLAC is lossless, roughly half the size of WAV, and plays on most players except older Apple ones. Bitrate does not apply: lossless has no target bitrate.'], warnings: [], out: 'audio.flac' };
        if (f === 'opus') return { args: ['-vn', '-c:a', 'libopus', '-b:a', br + 'k'], notes: ['Opus is the best quality per bit, but older Apple devices will not play it.'], warnings: [], out: 'audio.opus' };
        if (f === 'm4a') return { args: ['-vn', '-c:a', 'aac', '-b:a', br + 'k'], notes: ['M4A/AAC plays everywhere Apple does.'], warnings: [], out: 'audio.m4a' };
        return { args: ['-vn', '-c:a', 'libmp3lame', '-b:a', br + 'k'], notes: ['MP3 at ' + br + ' kbps is fine for speech and podcasts.'], warnings: [], out: 'audio.mp3' };
      }
    },
    {
      id: 'trim',
      label: 'Cut a section out',
      hint: 'Re-encoding is frame accurate, stream copy is instant',
      fields: [
        { k: 'start', label: 'Start (hh:mm:ss)', type: 'text', def: '00:00:10' },
        { k: 'end', label: 'End (hh:mm:ss)', type: 'text', def: '00:00:40' },
        { k: 'copy', label: 'Stream copy (instant, cuts on keyframes)', type: 'select', options: [['yes', 'Yes'], ['no', 'No, re-encode']], def: 'no' }
      ],
      build: function (v) {
        var start = String(v.start || '00:00:00'), end = String(v.end || '00:01:00');
        var warnings = [];
        var s = parseTime(start), e = parseTime(end);
        if (!isFinite(s)) warnings.push('Could not read "' + start + '" as a time. Use hh:mm:ss, mm:ss, or seconds.');
        if (!isFinite(e)) warnings.push('Could not read "' + end + '" as a time. Use hh:mm:ss, mm:ss, or seconds.');
        if (isFinite(s) && isFinite(e) && e <= s) warnings.push('End (' + end + ') is not after start (' + start + '): the output will be empty.');
        var base = ['-ss', start, '-to', end];
        if (v.copy === 'yes') {
          return { args: base.concat(['-c', 'copy', '-avoid_negative_ts', 'make_zero']),
            notes: ['Stream copy takes seconds and keeps the original quality. The cut lands on the nearest keyframe, so the start can be a second or two early and the first frames can freeze.'],
            warnings: warnings.concat(['If the cut must land exactly on your timestamp, re-encode instead: stream copy always lands on a keyframe.']), out: 'clip.mp4' };
        }
        return { args: base.concat(['-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart']),
          notes: ['Re-encoded: the cut is frame accurate. Seeking after -i is slower on long files, because ffmpeg decodes up to the cut point — that is what buys the accuracy.'], warnings: warnings, out: 'clip.mp4' };
      }
    },
    {
      id: 'vertical',
      label: 'Make it 9:16 for Reels, TikTok, Shorts',
      hint: 'Crop to fill, pad with bars, or blur the background',
      fields: [
        { k: 'mode', label: 'Mode', type: 'select', options: [['crop', 'Crop to fill (loses edges)'], ['pad', 'Pad with black bars'], ['blur', 'Blurred background (keeps everything)']], def: 'crop' },
        { k: 'size', label: 'Output size', type: 'select', options: [['1080x1920', '1080 x 1920'], ['720x1280', '720 x 1280']], def: '1080x1920' }
      ],
      build: function (v) {
        var size = (v.size || '1080x1920').split('x');
        var w = size[0], h = size[1];
        if (v.mode === 'blur') {
          var fc = '[0:v]scale=' + w + ':' + h + ':force_original_aspect_ratio=increase,crop=' + w + ':' + h + ',gblur=sigma=40[bg];' +
            '[0:v]scale=' + w + ':' + h + ':force_original_aspect_ratio=decrease[fg];[bg][fg]overlay=(W-w)/2:(H-h)/2[v]';
          return { args: ['-filter_complex', fc, '-map', '[v]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'copy'],
            notes: ['The blurred background is the same video, zoomed in and blurred, so nothing is cropped and there are no black bars.'],
            warnings: [], out: 'vertical.mp4' };
        }
        var filter = v.mode === 'pad'
          ? 'scale=' + w + ':' + h + ':force_original_aspect_ratio=decrease,pad=' + w + ':' + h + ':(ow-iw)/2:(oh-ih)/2:black'
          : 'scale=' + w + ':' + h + ':force_original_aspect_ratio=increase,crop=' + w + ':' + h;
        return { args: ['-vf', filter, '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'copy'],
          notes: [v.mode === 'pad' ? 'Padding keeps the whole frame and adds black bars top and bottom.' : 'Cropping fills the screen and cuts the left and right edges.'],
          warnings: v.mode === 'crop' ? ['Check that faces and captions are not near the edges: they will be cut.'] : [],
          out: 'vertical.mp4' };
      }
    },
    {
      id: 'gif',
      label: 'Make a GIF',
      hint: 'Two-pass palette, which is the only way it looks right',
      fields: [
        { k: 'fps', label: 'Frames per second', type: 'number', def: 12, min: 5 },
        { k: 'width', label: 'Width (px)', type: 'number', def: 480, min: 100 },
        { k: 'duration', label: 'Length (seconds)', type: 'number', def: 6, min: 1 },
        { k: 'start', label: 'Start (hh:mm:ss)', type: 'text', def: '00:00:00' }
      ],
      build: function (v) {
        var fps = num(v.fps, 12), w = num(v.width, 480), dur = num(v.duration, 6);
        return { args: ['-ss', String(v.start || '00:00:00'), '-t', String(dur), '-vf',
          'fps=' + fps + ',scale=' + w + ':-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=256[p];[b][p]paletteuse=dither=sierra2_4a', '-loop', '0'],
          notes: ['Generates its own 256-colour palette first, which is why this looks better than a one-pass GIF. ' + dur + ' seconds at ' + fps + ' fps keeps the file small — GIFs have no real compression, so length is the size.'],
          warnings: dur > 10 ? ['Over 10 seconds a GIF gets very large. Cut it shorter, or use a muted looping MP4 instead.'] : [], out: 'clip.gif' };
      }
    },
    {
      id: 'subs',
      label: 'Burn subtitles into the video',
      hint: 'Hard-coded captions that survive every player',
      fields: [
        { k: 'file', label: 'Subtitle file', type: 'text', def: 'subs.srt' },
        { k: 'size', label: 'Font size', type: 'number', def: 22, min: 10 }
      ],
      build: function (v) {
        var size = num(v.size, 22);
        var file = v.file || 'subs.srt';
        var warnings = [];
        /* A ':' or an apostrophe in the subtitle file name cannot be opened
           by ffmpeg's subtitles filter at all — not escaped, not quoted
           (verified against ffmpeg 8.1.2 at the argv level, so this is not
           a shell-quoting problem). Say so up front instead of handing
           over a command that is guaranteed to fail. */
        if (file.indexOf(':') !== -1 || file.indexOf("'") !== -1) {
          warnings.push('This file name contains ' + (file.indexOf(':') !== -1 ? "a ':'" : 'an apostrophe') + ", which ffmpeg's subtitles filter cannot open at all — not even escaped. Copy it to a plain name like subs.srt first.");
        }
        /* The style list contains commas, which libavfilter reads as filter
           separators — so they must be escaped (\,) or the whole command
           fails to parse. The file path is escaped the same way, so a comma
           or bracket in a folder name does not break it either. */
        var style = 'Fontsize=' + size + '\\,Outline=2\\,Shadow=0\\,MarginV=40';
        return { args: ['-vf', 'subtitles=' + escapeFilter(file) + ':force_style=' + style, '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'copy'],
          notes: ['Burned in: the captions are part of the picture, so no player can turn them off or break them.'],
          warnings: warnings.concat(['Needs a build with libass (the standard ffmpeg builds have it). On Windows, use a plain file name in the current folder — a drive letter like C: will not work.']), out: 'subtitled.mp4' };
      }
    },
    {
      id: 'loudness',
      label: 'Fix the volume for social',
      hint: 'Normalise to -14 LUFS, the level platforms expect',
      fields: [
        { k: 'mode', label: 'Mode', type: 'select', options: [['quick', 'Quick — one pass'], ['accurate', 'Accurate — two passes (measured)']], def: 'quick' },
        { k: 'lufs', label: 'Target loudness (LUFS)', type: 'number', def: -14, min: -30 },
        { k: 'tp', label: 'True peak (dBTP)', type: 'number', def: -1.5, min: -9 }
      ],
      build: function (v, ctx) {
        var lufs = num(v.lufs, -14), tp = num(v.tp, -1.5);
        var input = (ctx && ctx.input) || 'input.mp4';
        var output = (ctx && ctx.output) || 'normalised.mp4';
        var shell = (ctx && ctx.shell) || 'bash';
        var base = 'loudnorm=I=' + lufs + ':TP=' + tp + ':LRA=11';
        if (v.mode === 'accurate') {
          var measure = assemble('ffmpeg', [{ pre: [], file: input }],
            ['-af', base + ':print_format=json', '-f', 'null', '-'], null, shell);
          var apply = assemble('ffmpeg', [{ pre: [], file: input }],
            ['-af', base + ':measured_I=<input_i>:measured_TP=<input_tp>:measured_LRA=<input_lra>:measured_thresh=<input_thresh>:offset=<target_offset>:linear=true',
              '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000'], output, shell);
          return {
            commands: [measure, apply],
            notes: ['Step 1 only measures: it prints a JSON block to stderr with input_i, input_tp, input_lra, input_thresh and target_offset. Step 2 feeds those five values back with linear=true, so one constant gain is applied instead of a compressor that pumps.',
              'YouTube and Spotify normalise playback to about -14 LUFS; podcasts usually aim for -16.'],
            warnings: ['Replace each <...> placeholder in step 2 with the matching value from step 1 before running it: <input_i> with input_i, <input_tp> with input_tp, and so on.'],
            out: output
          };
        }
        return { args: ['-af', base, '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000'],
          notes: ['YouTube, Spotify and TikTok all normalise to about -14 LUFS. Matching it yourself means your video is not turned down later.',
            'The output sample rate is pinned to 48 kHz: loudnorm resamples internally to 192 kHz, and without -ar you get an odd sample rate back.'],
          warnings: ['Single pass loudnorm is good, not perfect — it guesses as it goes. For a deliverable, use the accurate two-pass mode.'], out: 'normalised.mp4' };
      }
    },
    {
      id: 'speed',
      label: 'Speed it up or slow it down',
      hint: 'Keeps the audio in sync and the pitch sane',
      fields: [
        { k: 'factor', label: 'Speed factor', type: 'number', def: 1.5, min: 0.1 },
        { k: 'pitch', label: 'Keep pitch', type: 'select', options: [['yes', 'Yes'], ['no', 'No, chipmunk is fine']], def: 'yes' },
        { k: 'audio', label: 'Source has an audio track', type: 'select', options: [['yes', 'Yes'], ['no', 'No, silent video']], def: 'yes' }
      ],
      build: function (v) {
        var f = num(v.factor, 1.5);
        var video = 'setpts=' + Number((1 / f).toFixed(4)) + '*PTS';
        var warnings = [];
        if (f > 4) warnings.push('Above 4x the motion gets choppy: consider cutting instead, or accept the strobe look.');
        if (f < 0.25) warnings.push('Below 0.25x the audio stretches a long way and starts to sound smeared.');
        if (v.audio === 'no') {
          return { args: ['-filter_complex', '[0:v]' + video + '[v]', '-map', '[v]', '-an', '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p'],
            notes: ['Video only: a silent source has no audio stream, and asking for [0:a] would fail the whole command.'],
            warnings: warnings, out: 'sped.mp4' };
        }
        var audio = v.pitch === 'no' ? 'asetrate=44100*' + f + ',aresample=44100' : atempoChain(f);
        if (v.pitch === 'no') warnings.push('The chipmunk mode assumes 44.1 kHz audio. If the source is 48 kHz (most video), the speed and pitch will be slightly off — check with the inspect recipe first.');
        return { args: ['-filter_complex', '[0:v]' + video + '[v];[0:a]' + audio + '[a]', '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac'],
          notes: [v.pitch === 'no' ? 'Pitch shifts with the speed, which is what you want for a chipmunk effect.' : 'atempo keeps the pitch natural; long chains are split automatically, because one atempo only allows 0.5x to 2.0x.'],
          warnings: warnings, out: 'sped.mp4' };
      }
    },
    {
      id: 'thumb',
      label: 'Grab a frame as an image',
      hint: 'A cover image from any moment',
      fields: [
        { k: 'time', label: 'Time (hh:mm:ss)', type: 'text', def: '00:00:05' },
        { k: 'width', label: 'Width (px, 0 keeps the original)', type: 'number', def: 0 }
      ],
      build: function (v) {
        var w = num(v.width, 0);
        var args = ['-ss', String(v.time || '00:00:00'), '-frames:v', '1', '-q:v', '2'];
        if (w > 0) args = args.concat(['-vf', 'scale=' + w + ':-2']);
        return { args: args, notes: ['One frame, high quality JPEG. Move the timestamp until the frame looks right. Seeking after -i is frame accurate.'], warnings: [], out: 'frame.jpg' };
      }
    },
    {
      id: 'watermark',
      label: 'Add a logo watermark',
      hint: 'A corner logo that survives re-uploads',
      fields: [
        { k: 'image', label: 'Logo image (PNG with transparency)', type: 'text', def: 'logo.png' },
        { k: 'position', label: 'Position', type: 'select', options: [['br', 'Bottom right'], ['bl', 'Bottom left'], ['tr', 'Top right'], ['tl', 'Top left']], def: 'br' },
        { k: 'size', label: 'Logo width (px)', type: 'number', def: 160, min: 32 },
        { k: 'margin', label: 'Margin from the edge (px)', type: 'number', def: 24, min: 0 }
      ],
      build: function (v) {
        var size = num(v.size, 160), m = num(v.margin, 24);
        var pos = { br: 'W-w-' + m + ':H-h-' + m, bl: m + ':H-h-' + m, tr: 'W-w-' + m + ':' + m, tl: m + ':' + m }[v.position || 'br'];
        var fc = '[1:v]scale=' + size + ':-1[wm];[0:v][wm]overlay=' + pos + '[v]';
        return {
          inputs: [{ pre: [], file: '__INPUT__' }, { pre: [], file: v.image || 'logo.png' }],
          args: ['-filter_complex', fc, '-map', '[v]', '-map', '0:a?', '-c:v', 'libx264', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'copy'],
          notes: ['The logo is scaled to ' + size + ' px wide and placed ' + m + ' px from the corner. Use a PNG with a transparent background, or the logo box will cover the video.',
            'The audio map is optional (0:a?), so this also works on silent video.'],
          warnings: [], out: 'watermarked.mp4'
        };
      }
    },
    {
      id: 'remux',
      label: 'Change the container, keep the quality',
      hint: 'MKV to MP4 and back, without re-encoding',
      fields: [
        { k: 'container', label: 'New container', type: 'select', options: [['mp4', 'MP4'], ['mkv', 'MKV'], ['mov', 'MOV']], def: 'mp4' }
      ],
      build: function (v) {
        var ext = v.container || 'mp4';
        var args = ['-c', 'copy'];
        if (ext !== 'mkv') args = args.concat(['-movflags', '+faststart']);
        return { args: args,
          notes: ['No re-encoding: the video and audio streams are copied untouched, so this takes seconds and loses nothing.'],
          warnings: ['The new container has to support the streams inside. MP4 cannot hold some subtitle formats, and MOV/MP4 will refuse codecs like VP9 — if it errors, convert instead.'],
          out: 'remuxed.' + ext };
      }
    },
    {
      id: 'concat',
      label: 'Join clips together',
      hint: 'One file list, no re-encoding when the clips match',
      fields: [
        { k: 'list', label: 'List file', type: 'text', def: 'list.txt' }
      ],
      build: function (v) {
        return {
          /* The list file IS the input: there is no -i input.mp4 here.
             v1 added both, and ffmpeg silently ignored the list. */
          inputs: [{ pre: ['-f', 'concat', '-safe', '0'], file: v.list || 'list.txt' }],
          args: ['-c', 'copy'],
          notes: ["list.txt holds one line per clip: file 'clip1.mp4'. All clips must share codec, size and frame rate, or use the concat filter instead.",
            'With -safe 0 the list may point at files in other folders; without it, ffmpeg refuses paths outside the list file\u2019s folder.'],
          warnings: ['If the clips differ in size or codec, the copy fails or plays badly. Re-encode them first.'], out: 'joined.mp4'
        };
      }
    }
  ];

  function recipeById(id) {
    return RECIPES.filter(function (r) { return r.id === id; })[0] || RECIPES[0];
  }

  function build(id, values, opts) {
    var recipe = recipeById(id);
    var v = values || {};
    var shell = (opts && opts.shell === 'powershell') ? 'powershell' : 'bash';
    var input = v.input || 'input.mp4';
    var output = v.output || null;
    var ctx = { input: input, output: output, shell: shell };
    var r = recipe.build(v, ctx);
    var out = output || r.out;
    var tool = r.tool || 'ffmpeg';
    var inputs;
    if (r.inputs) {
      inputs = r.inputs.map(function (inp) {
        return { pre: inp.pre || [], file: inp.file === '__INPUT__' ? input : inp.file };
      });
    } else {
      inputs = [{ pre: [], file: input }];
    }
    var commands;
    if (r.commands) {
      commands = r.commands;
    } else if (tool === 'ffprobe') {
      commands = [assemble('ffprobe', [], r.args.concat([input]), null, shell)];
    } else {
      commands = [assemble('ffmpeg', inputs, r.args, out, shell)];
    }
    return {
      id: recipe.id, label: recipe.label, command: commands[0], commands: commands,
      args: r.args, notes: r.notes || [], warnings: r.warnings || [],
      output: out || '', shell: shell, tool: tool
    };
  }

  function defaults(id) {
    var recipe = recipeById(id);
    var out = {};
    recipe.fields.forEach(function (f) { out[f.k] = f.def; });
    return out;
  }

  return { VERSION: VERSION, RECIPES: RECIPES, recipeById: recipeById, build: build, defaults: defaults, q: q, qarg: qarg, atempoChain: atempoChain, parseTime: parseTime, escapeFilter: escapeFilter };
});
