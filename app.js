/* ffmpegchef - builds correct ffmpeg commands for the jobs people actually do. Zero dependencies. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Ffmpegchef = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  function q(s) {
    s = String(s == null ? '' : s);
    if (s === '') return "''";
    if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(s)) return s;
    return "'" + s.replace(/'/g, "'\\''") + "'";
  }

  function qarg(s) {
    s = String(s == null ? '' : s);
    if (/^[A-Za-z0-9_@%+=:,./-]+$/.test(s)) return s;
    return "'" + s.replace(/'/g, "'\\''") + "'";
  }

  function num(v, fallback) {
    var n = Number(v);
    return isFinite(n) && n !== 0 ? n : fallback;
  }

  function atempoChain(factor) {
    var parts = [];
    var f = factor;
    while (f > 2) { parts.push('atempo=2.0'); f = f / 2; }
    while (f < 0.5) { parts.push('atempo=0.5'); f = f / 0.5; }
    parts.push('atempo=' + Number(f.toFixed(4)));
    return parts.join(',');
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
        var totalKbps = (mb * 8 * 1024 * 1024) / secs / 1000;
        var videoKbps = Math.max(200, Math.round(totalKbps - ab));
        var notes = ['About ' + Math.round(totalKbps) + ' kbps in total for ' + mb + ' MB over ' + secs + ' s. ' + ab + ' kbps goes to audio, so video gets ' + videoKbps + ' kbps.'];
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
      id: 'audio',
      label: 'Pull the audio out',
      hint: 'MP3 for everywhere, M4A for Apple, WAV for editing',
      fields: [
        { k: 'format', label: 'Format', type: 'select', options: [['mp3', 'MP3'], ['m4a', 'M4A (AAC)'], ['wav', 'WAV'], ['opus', 'Opus']], def: 'mp3' },
        { k: 'bitrate', label: 'Bitrate (kbps)', type: 'number', def: 192, min: 64 }
      ],
      build: function (v) {
        var f = v.format || 'mp3', br = num(v.bitrate, 192);
        if (f === 'wav') return { args: ['-vn', '-acodec', 'pcm_s16le', '-ar', '48000'], notes: ['WAV is uncompressed: roughly 5.5 MB per minute at 48 kHz stereo.'], warnings: [], out: 'audio.wav' };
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
        var base = ['-ss', start, '-to', end];
        if (v.copy === 'yes') {
          return { args: base.concat(['-c', 'copy', '-avoid_negative_ts', 'make_zero']),
            notes: ['Stream copy takes seconds and keeps the original quality, but the cut lands on the nearest keyframe, so it can be off by a second or two.'],
            warnings: [], out: 'clip.mp4' };
        }
        return { args: base.concat(['-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-c:a', 'aac', '-b:a', '160k']),
          notes: ['Re-encoded: the cut is frame accurate.'], warnings: [], out: 'clip.mp4' };
      }
    },
    {
      id: 'vertical',
      label: 'Make it 9:16 for Reels, TikTok, Shorts',
      hint: 'Crop to fill, or pad with bars',
      fields: [
        { k: 'mode', label: 'Mode', type: 'select', options: [['crop', 'Crop to fill (loses edges)'], ['pad', 'Pad with black bars']], def: 'crop' },
        { k: 'size', label: 'Output size', type: 'select', options: [['1080x1920', '1080 x 1920'], ['720x1280', '720 x 1280']], def: '1080x1920' }
      ],
      build: function (v) {
        var size = (v.size || '1080x1920').split('x');
        var w = size[0], h = size[1];
        var filter = v.mode === 'pad'
          ? 'scale=' + w + ':' + h + ':force_original_aspect_ratio=decrease,pad=' + w + ':' + h + ':(ow-iw)/2:(oh-ih)/2:black'
          : 'scale=' + w + ':' + h + ':force_original_aspect_ratio=increase,crop=' + w + ':' + h;
        return { args: ['-vf', filter, '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-c:a', 'copy'],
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
        { k: 'start', label: 'Start (hh:mm:ss)', type: 'text', def: '00:00:00' }
      ],
      build: function (v) {
        var fps = num(v.fps, 12), w = num(v.width, 480);
        return { args: ['-ss', String(v.start || '00:00:00'), '-t', '6', '-vf',
          'fps=' + fps + ',scale=' + w + ':-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=256[p];[b][p]paletteuse=dither=sierra2_4a', '-loop', '0'],
          notes: ['Generates its own 256-colour palette first, which is why this looks better than a one-pass GIF. Six seconds keeps the file small.'],
          warnings: [], out: 'clip.gif' };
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
        var style = 'Fontsize=' + size + ',Outline=2,Shadow=0,MarginV=40';
        return { args: ['-vf', 'subtitles=' + (v.file || 'subs.srt') + ':force_style=' + style, '-c:v', 'libx264', '-crf', '20', '-c:a', 'copy'],
          notes: ['Burned in: the captions are part of the picture, so no player can turn them off or break them.'],
          warnings: ['On Windows, quote the whole filter and use forward slashes in the path.'], out: 'subtitled.mp4' };
      }
    },
    {
      id: 'loudness',
      label: 'Fix the volume for social',
      hint: 'Normalise to -14 LUFS, the level platforms expect',
      fields: [
        { k: 'lufs', label: 'Target loudness (LUFS)', type: 'number', def: -14, min: -30 },
        { k: 'tp', label: 'True peak (dBTP)', type: 'number', def: -1.5, min: -9 }
      ],
      build: function (v) {
        var lufs = num(v.lufs, -14), tp = num(v.tp, -1.5);
        return { args: ['-af', 'loudnorm=I=' + lufs + ':TP=' + tp + ':LRA=11', '-c:v', 'copy'],
          notes: ['YouTube, Spotify and TikTok all normalise to about -14 LUFS. Matching it yourself means your video is not turned down later.'],
          warnings: ['Single pass loudnorm is good, not perfect. For a deliverable, run it twice: once to measure, once with measured values.'], out: 'normalised.mp4' };
      }
    },
    {
      id: 'speed',
      label: 'Speed it up or slow it down',
      hint: 'Keeps the audio in sync and the pitch sane',
      fields: [
        { k: 'factor', label: 'Speed factor', type: 'number', def: 1.5, min: 0.1 },
        { k: 'pitch', label: 'Keep pitch', type: 'select', options: [['yes', 'Yes'], ['no', 'No, chipmunk is fine']], def: 'yes' }
      ],
      build: function (v) {
        var f = num(v.factor, 1.5);
        var video = 'setpts=' + Number((1 / f).toFixed(4)) + '*PTS';
        var audio = v.pitch === 'no' ? 'asetrate=44100*' + f + ',aresample=44100' : atempoChain(f);
        return { args: ['-filter_complex', '[0:v]' + video + '[v];[0:a]' + audio + '[a]', '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-crf', '20', '-c:a', 'aac'],
          notes: [v.pitch === 'no' ? 'Pitch shifts with the speed, which is what you want for a chipmunk effect.' : 'atempo keeps the pitch natural; long chains are split automatically.'],
          warnings: [], out: 'sped.mp4' };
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
        return { args: args, notes: ['One frame, high quality JPEG. Move the timestamp until the frame looks right.'], warnings: [], out: 'frame.jpg' };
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
        return { args: ['-f', 'concat', '-safe', '0', '-i', q(v.list || 'list.txt'), '-c', 'copy'],
          notes: ["list.txt holds one line per clip: file 'clip1.mp4'. All clips must share codec, size and frame rate, or use the concat filter instead."],
          warnings: ['If the clips differ in size or codec, the copy fails or plays badly. Re-encode them first.'], out: 'joined.mp4' };
      }
    }
  ];

  function recipeById(id) {
    return RECIPES.filter(function (r) { return r.id === id; })[0] || RECIPES[0];
  }

  function build(id, values) {
    var recipe = recipeById(id);
    var v = values || {};
    var r = recipe.build(v);
    var input = v.input || 'input.mp4';
    var output = v.output || r.out;
    var cmd = 'ffmpeg -i ' + q(input) + ' ' + r.args.map(qarg).join(' ') + ' ' + q(output);
    return {
      id: recipe.id, label: recipe.label, command: cmd, args: r.args,
      notes: r.notes || [], warnings: r.warnings || [], output: output
    };
  }

  function defaults(id) {
    var recipe = recipeById(id);
    var out = {};
    recipe.fields.forEach(function (f) { out[f.k] = f.def; });
    return out;
  }

  return { RECIPES: RECIPES, recipeById: recipeById, build: build, defaults: defaults, q: q, qarg: qarg, atempoChain: atempoChain };
});
