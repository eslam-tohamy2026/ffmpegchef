'use strict';
var assert = require('assert');
var fs = require('fs');
var os = require('os');
var path = require('path');
var cp = require('child_process');
var C = require('./app.js');

var tests = [];
function test(name, fn) { tests.push([name, fn]); }

test('version is 2.0.0 and matches package.json', function () {
  assert.equal(C.VERSION, '2.0.0');
  var pkg = JSON.parse(fs.readFileSync(path.join(__dirname, 'package.json'), 'utf8'));
  assert.equal(pkg.version, C.VERSION);
  assert.equal(pkg.scripts.test, 'node test.js');
});

test('quotes paths with spaces and apostrophes (bash)', function () {
  assert.equal(C.q('a.mp4'), 'a.mp4');
  assert.equal(C.q('my reel.mp4'), "'my reel.mp4'");
  assert.equal(C.q("sam's clip.mp4"), "'sam'\\''s clip.mp4'");
  assert.equal(C.q(''), "''");
});

test('quotes paths for PowerShell (apostrophe doubled)', function () {
  assert.equal(C.q('my reel.mp4', 'powershell'), "'my reel.mp4'");
  assert.equal(C.q("sam's clip.mp4", 'powershell'), "'sam''s clip.mp4'");
  assert.equal(C.q('a.mp4', 'powershell'), 'a.mp4');
});

test('quotes shell metacharacters in filter arguments', function () {
  assert.equal(C.qarg('-vf'), '-vf');
  assert.equal(C.qarg('scale=1080:1920'), 'scale=1080:1920');
  assert.equal(C.qarg('[0:v]setpts=0.5*PTS[v]'), "'[0:v]setpts=0.5*PTS[v]'");
  assert.equal(C.qarg('a<b', 'powershell'), "'a<b'");
});

test('parseTime reads seconds, mm:ss and hh:mm:ss', function () {
  assert.equal(C.parseTime('90'), 90);
  assert.equal(C.parseTime('01:30'), 90);
  assert.equal(C.parseTime('01:00:00'), 3600);
  assert.equal(C.parseTime('00:00:07.5'), 7.5);
  assert.ok(isNaN(C.parseTime('nope')));
  assert.ok(isNaN(C.parseTime('12:34:56:78')));
});

test('escapeFilter escapes filter syntax in file paths', function () {
  assert.equal(C.escapeFilter('subs.srt'), 'subs.srt');
  assert.equal(C.escapeFilter("my:file's.srt"), "my\\:file\\'s.srt");
  assert.equal(C.escapeFilter('a,b.srt'), 'a\\,b.srt');
});

test('every command starts with ffmpeg -n (never overwrites silently)', function () {
  C.RECIPES.forEach(function (recipe) {
    if (recipe.id === 'probe') return;
    var values = C.defaults(recipe.id);
    values.input = 'in.mp4';
    var r = C.build(recipe.id, values);
    assert.ok(r.command.indexOf('ffmpeg -n -i') === 0 || r.command.indexOf('ffmpeg -n -f concat') === 0, recipe.id + ': ' + r.command);
  });
});

test('compress maths: decimal MB with 5% container reserve', function () {
  var r = C.build('compress', { input: 'in.mp4', target: 16, duration: 60, audio: 128 });
  var m = r.command.match(/-b:v (\d+)k/);
  assert.ok(m, 'has a video bitrate');
  var expected = Math.max(200, Math.round((16 * 8000 / 60) * 0.95 - 128));
  assert.equal(Number(m[1]), expected);
  assert.equal(expected, 1899);
  assert.ok(r.command.indexOf('-movflags +faststart') !== -1);
  assert.ok(r.command.indexOf('-pix_fmt yuv420p') !== -1);
});

test('compress warns when the bitrate is too low to look good', function () {
  var r = C.build('compress', { input: 'a.mp4', target: 5, duration: 300, audio: 128 });
  assert.ok(r.warnings.length > 0);
});

test('convert: CRF, preset, even dimensions, faststart', function () {
  var r = C.build('convert', { input: 'in.mov', crf: '18', preset: 'slow', height: '0' });
  assert.ok(r.command.indexOf('-crf 18') !== -1);
  assert.ok(r.command.indexOf('-preset slow') !== -1);
  assert.ok(r.command.indexOf('trunc(iw/2)*2') !== -1, 'forces even dimensions');
  assert.ok(r.command.indexOf('-movflags +faststart') !== -1);
  var scaled = C.build('convert', { input: 'in.mov', crf: '20', preset: 'medium', height: '720' });
  assert.ok(scaled.command.indexOf('scale=-2:720') !== -1);
});

test('probe is an ffprobe command, not ffmpeg', function () {
  var r = C.build('probe', { input: 'in.mp4' });
  assert.equal(r.tool, 'ffprobe');
  assert.ok(r.command.indexOf('ffprobe -v error') === 0);
  assert.ok(r.command.indexOf('show_entries') !== -1);
  assert.ok(r.command.indexOf('in.mp4') !== -1);
  assert.equal(r.output, '');
});

test('audio extraction for each format', function () {
  assert.ok(C.build('audio', { format: 'mp3', bitrate: 192 }).command.indexOf('libmp3lame') !== -1);
  assert.ok(C.build('audio', { format: 'wav' }).command.indexOf('pcm_s16le') !== -1);
  assert.ok(C.build('audio', { format: 'm4a' }).command.indexOf('audio.m4a') !== -1);
  var flac = C.build('audio', { format: 'flac' });
  assert.ok(flac.command.indexOf('-c:a flac') !== -1);
  assert.equal(flac.output, 'audio.flac');
});

test('trim: copy is instant, re-encode is accurate', function () {
  var copy = C.build('trim', { start: '00:00:05', end: '00:00:15', copy: 'yes' });
  assert.ok(copy.command.indexOf('-c copy') !== -1);
  assert.ok(copy.warnings.some(function (w) { return w.indexOf('keyframe') !== -1; }));
  var accurate = C.build('trim', { start: '00:00:05', end: '00:00:15', copy: 'no' });
  assert.ok(accurate.command.indexOf('-crf 20') !== -1);
  assert.ok(accurate.command.indexOf('-pix_fmt yuv420p') !== -1);
});

test('trim warns on end before start and on unreadable times', function () {
  var bad = C.build('trim', { start: '00:01:00', end: '00:00:10', copy: 'no' });
  assert.ok(bad.warnings.length > 0);
  var unreadable = C.build('trim', { start: 'soon', end: '00:00:10', copy: 'no' });
  assert.ok(unreadable.warnings.some(function (w) { return w.indexOf('soon') !== -1; }));
});

test('vertical crop, pad and blurred-background filters', function () {
  var crop = C.build('vertical', { mode: 'crop', size: '1080x1920' });
  assert.ok(crop.command.indexOf('force_original_aspect_ratio=increase,crop=1080:1920') !== -1);
  var pad = C.build('vertical', { mode: 'pad', size: '720x1280' });
  assert.ok(pad.command.indexOf('force_original_aspect_ratio=decrease,pad=720:1280') !== -1);
  var blur = C.build('vertical', { mode: 'blur', size: '1080x1920' });
  assert.ok(blur.command.indexOf('gblur=sigma=40') !== -1);
  assert.ok(blur.command.indexOf('overlay=(W-w)/2:(H-h)/2') !== -1);
  assert.ok(blur.command.indexOf('-pix_fmt yuv420p') !== -1);
});

test('gif uses a two-pass palette and honours duration', function () {
  var r = C.build('gif', { fps: 12, width: 480, duration: 6, start: '00:00:02' });
  assert.ok(r.command.indexOf('palettegen') !== -1);
  assert.ok(r.command.indexOf('paletteuse') !== -1);
  assert.ok(r.command.indexOf('-loop 0') !== -1);
  assert.ok(r.command.indexOf('-t 6') !== -1);
  var long = C.build('gif', { fps: 12, width: 480, duration: 15, start: '00:00:00' });
  assert.ok(long.warnings.length > 0, 'long GIFs warn about size');
});

test('subs: style commas are escaped so the filter parses', function () {
  var r = C.build('subs', { input: 'in.mp4', file: 'subs.srt', size: 22 });
  assert.ok(r.command.indexOf('force_style=Fontsize=22\\,Outline=2\\,Shadow=0\\,MarginV=40') !== -1);
  assert.ok(r.command.indexOf(',Outline=2,Shadow') === -1, 'no bare commas in the style list');
  assert.ok(r.command.indexOf('-pix_fmt yuv420p') !== -1);
  var tricky = C.build('subs', { input: 'in.mp4', file: "my:subs's.srt", size: 22 });
  assert.equal(C.escapeFilter("my:subs's.srt"), "my\\:subs\\'s.srt");
  assert.ok(tricky.warnings.some(function (w) { return w.indexOf('cannot open') !== -1 && w.indexOf('subs.srt') !== -1; }),
    'colon/apostrophe filenames warn instead of emitting a doomed command');
  var plain = C.build('subs', { input: 'in.mp4', file: 'subs.srt', size: 22 });
  assert.ok(!plain.warnings.some(function (w) { return w.indexOf('cannot open') !== -1; }));
});

test('loudness quick pins 48 kHz and a real audio codec', function () {
  var r = C.build('loudness', { mode: 'quick', lufs: -14, tp: -1.5 });
  assert.ok(r.command.indexOf('-ar 48000') !== -1);
  assert.ok(r.command.indexOf('-c:a aac') !== -1);
  assert.ok(r.command.indexOf('-b:a 192k') !== -1);
});

test('loudness accurate is two commands: measure then linear apply', function () {
  var r = C.build('loudness', { mode: 'accurate', lufs: -14, tp: -1.5 });
  assert.equal(r.commands.length, 2);
  assert.ok(r.commands[0].indexOf('print_format=json') !== -1);
  assert.ok(r.commands[0].indexOf('-f null -') !== -1);
  assert.ok(r.commands[1].indexOf('linear=true') !== -1);
  assert.ok(r.commands[1].indexOf('measured_I=<input_i>') !== -1);
  assert.ok(r.commands[1].indexOf('offset=<target_offset>') !== -1);
  assert.ok(r.warnings.some(function (w) { return w.indexOf('placeholder') !== -1; }));
});

test('speed splits atempo into legal steps', function () {
  assert.equal(C.atempoChain(1.5), 'atempo=1.5');
  assert.equal(C.atempoChain(3), 'atempo=2.0,atempo=1.5');
  assert.equal(C.atempoChain(0.25), 'atempo=0.5,atempo=0.5');
});

test('speed on silent video drops the audio chain entirely', function () {
  var r = C.build('speed', { input: 'silent.mp4', factor: 1.5, pitch: 'yes', audio: 'no' });
  assert.ok(r.command.indexOf('[0:a]') === -1);
  assert.ok(r.command.indexOf('-an') !== -1);
  assert.ok(r.command.indexOf('setpts=0.6667*PTS') !== -1);
});

test('speed chipmunk mode warns about the 44.1 kHz assumption', function () {
  var r = C.build('speed', { input: 'in.mp4', factor: 2, pitch: 'no', audio: 'yes' });
  assert.ok(r.warnings.some(function (w) { return w.indexOf('44.1') !== -1; }));
});

test('watermark overlays a scaled logo and maps audio optionally', function () {
  var r = C.build('watermark', { input: 'in.mp4', image: 'logo.png', position: 'br', size: 160, margin: 24 });
  assert.ok(r.command.indexOf('[1:v]scale=160:-1[wm]') !== -1);
  assert.ok(r.command.indexOf('overlay=W-w-24:H-h-24') !== -1);
  assert.ok(r.command.indexOf("'0:a?'") !== -1);
  assert.ok(r.command.indexOf('-i logo.png') !== -1);
  assert.ok(r.command.indexOf('-i in.mp4') !== -1);
});

test('remux copies streams; faststart only where the container supports it', function () {
  var mp4 = C.build('remux', { input: 'in.mkv', container: 'mp4' });
  assert.ok(mp4.command.indexOf('-c copy') !== -1);
  assert.ok(mp4.command.indexOf('-movflags +faststart') !== -1);
  assert.equal(mp4.output, 'remuxed.mp4');
  var mkv = C.build('remux', { input: 'in.mp4', container: 'mkv' });
  assert.ok(mkv.command.indexOf('+faststart') === -1);
});

test('concat: the list file is the only input, quoted exactly once', function () {
  var r = C.build('concat', { input: 'in.mp4', list: 'list.txt' });
  assert.equal(r.command, 'ffmpeg -n -f concat -safe 0 -i list.txt -c copy joined.mp4');
  assert.ok(r.command.indexOf('input.mp4') === -1, 'no stray default input');
  var spaced = C.build('concat', { input: 'in.mp4', list: 'my list.txt' });
  assert.ok(spaced.command.indexOf("-i 'my list.txt'") !== -1);
  assert.ok(spaced.command.indexOf("\\''") === -1, 'no double quoting');
});

test('every recipe builds a command with an output', function () {
  C.RECIPES.forEach(function (recipe) {
    var values = C.defaults(recipe.id);
    values.input = 'in.mp4';
    var r = C.build(recipe.id, values);
    assert.ok(r.commands.length >= 1, recipe.id);
    assert.ok(r.command.length > 20, recipe.id);
    assert.ok(r.command.indexOf('ffmpeg') === 0 || r.command.indexOf('ffprobe') === 0, recipe.id);
    if (recipe.id !== 'probe') assert.ok(r.output.length > 0, recipe.id);
  });
});

test('build honours the PowerShell shell option end to end', function () {
  var r = C.build('compress', { input: "sam's reel.mp4", target: 16, duration: 60, audio: 128 }, { shell: 'powershell' });
  assert.equal(r.shell, 'powershell');
  assert.ok(r.command.indexOf("'sam''s reel.mp4'") !== -1);
});

test('CLI prints the command and the notes', function () {
  var out = cp.execFileSync(process.execPath, [path.join(__dirname, 'cli.js'), '--recipe', 'compress', '--in', 'my reel.mp4', '--set', 'target=16', '--set', 'duration=45'], { encoding: 'utf8' });
  assert.ok(out.indexOf("ffmpeg -n -i 'my reel.mp4'") === 0);
  assert.ok(out.indexOf('note:') !== -1);
});

test('CLI json carries the command, args, notes, warnings and commands', function () {
  var out = cp.execFileSync(process.execPath, [path.join(__dirname, 'cli.js'), '--recipe', 'vertical', '--json'], { encoding: 'utf8' });
  var data = JSON.parse(out);
  assert.equal(data.id, 'vertical');
  assert.ok(Array.isArray(data.args));
  assert.ok(Array.isArray(data.commands));
  assert.equal(data.commands[0], data.command);
  assert.ok(data.command.indexOf('crop=1080:1920') !== -1);
});

test('CLI loudness accurate prints two numbered steps', function () {
  var out = cp.execFileSync(process.execPath, [path.join(__dirname, 'cli.js'), '--recipe', 'loudness', '--set', 'mode=accurate'], { encoding: 'utf8' });
  assert.ok(out.indexOf('Step 1 of 2:') !== -1);
  assert.ok(out.indexOf('Step 2 of 2:') !== -1);
  assert.ok(out.indexOf('linear=true') !== -1);
});

test('CLI PowerShell quoting doubles apostrophes', function () {
  var out = cp.execFileSync(process.execPath, [path.join(__dirname, 'cli.js'), '--recipe', 'compress', '--in', "sam's reel.mp4", '--shell', 'powershell'], { encoding: 'utf8' });
  assert.ok(out.indexOf("'sam''s reel.mp4'") !== -1);
});

test('CLI rejects an unknown recipe and an unknown shell', function () {
  var status = 0;
  try {
    cp.execFileSync(process.execPath, [path.join(__dirname, 'cli.js'), '--recipe', 'nope'], { stdio: 'pipe' });
  } catch (e) { status = e.status; }
  assert.equal(status, 2);
  status = 0;
  try {
    cp.execFileSync(process.execPath, [path.join(__dirname, 'cli.js'), '--shell', 'cmd'], { stdio: 'pipe' });
  } catch (e) { status = e.status; }
  assert.equal(status, 2);
});

test('CLI --version reports 2.0.0', function () {
  var out = cp.execFileSync(process.execPath, [path.join(__dirname, 'cli.js'), '--version'], { encoding: 'utf8' });
  assert.equal(out.trim(), 'ffmpegchef 2.0.0');
});

var failed = 0;
tests.forEach(function (t) {
  try { t[1](); console.log('  ok  ' + t[0]); }
  catch (e) { failed++; console.log('  FAIL ' + t[0] + '\n       ' + e.message); }
});
console.log('\n' + (tests.length - failed) + '/' + tests.length + ' passed');
process.exitCode = failed ? 1 : 0;
