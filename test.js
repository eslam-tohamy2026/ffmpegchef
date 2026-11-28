'use strict';
var assert = require('assert');
var fs = require('fs');
var os = require('os');
var path = require('path');
var cp = require('child_process');
var C = require('./app.js');

var tests = [];
function test(name, fn) { tests.push([name, fn]); }

test('quotes paths with spaces and apostrophes', function () {
  assert.equal(C.q('a.mp4'), 'a.mp4');
  assert.equal(C.q('my reel.mp4'), "'my reel.mp4'");
  assert.equal(C.q("sam's clip.mp4"), "'sam'\\''s clip.mp4'");
  assert.equal(C.q(''), "''");
});

test('quotes shell metacharacters in filter arguments', function () {
  assert.equal(C.qarg('-vf'), '-vf');
  assert.equal(C.qarg('scale=1080:1920'), 'scale=1080:1920');
  assert.equal(C.qarg('[0:v]setpts=0.5*PTS[v]'), "'[0:v]setpts=0.5*PTS[v]'");
});

test('compress maths: bitrate that hits the target size', function () {
  var r = C.build('compress', { input: 'in.mp4', target: 16, duration: 60, audio: 128 });
  var m = r.command.match(/-b:v (\d+)k/);
  assert.ok(m, 'has a video bitrate');
  var expected = Math.round((16 * 8 * 1024 * 1024) / 60 / 1000) - 128;
  assert.equal(Number(m[1]), expected);
  assert.ok(r.command.indexOf('-movflags +faststart') !== -1);
});

test('compress warns when the bitrate is too low to look good', function () {
  var r = C.build('compress', { input: 'a.mp4', target: 5, duration: 300, audio: 128 });
  assert.ok(r.warnings.length > 0);
});

test('audio extraction for each format', function () {
  assert.ok(C.build('audio', { format: 'mp3', bitrate: 192 }).command.indexOf('libmp3lame') !== -1);
  assert.ok(C.build('audio', { format: 'wav' }).command.indexOf('pcm_s16le') !== -1);
  assert.ok(C.build('audio', { format: 'm4a' }).command.indexOf('audio.m4a') !== -1);
});

test('trim: copy is instant, re-encode is accurate', function () {
  var copy = C.build('trim', { start: '00:00:05', end: '00:00:15', copy: 'yes' });
  assert.ok(copy.command.indexOf('-c copy') !== -1);
  var accurate = C.build('trim', { start: '00:00:05', end: '00:00:15', copy: 'no' });
  assert.ok(accurate.command.indexOf('-crf 20') !== -1);
});

test('vertical crop and pad filters', function () {
  var crop = C.build('vertical', { mode: 'crop', size: '1080x1920' });
  assert.ok(crop.command.indexOf('force_original_aspect_ratio=increase,crop=1080:1920') !== -1);
  var pad = C.build('vertical', { mode: 'pad', size: '720x1280' });
  assert.ok(pad.command.indexOf('force_original_aspect_ratio=decrease,pad=720:1280') !== -1);
});

test('gif uses a two-pass palette', function () {
  var r = C.build('gif', { fps: 12, width: 480, start: '00:00:02' });
  assert.ok(r.command.indexOf('palettegen') !== -1);
  assert.ok(r.command.indexOf('paletteuse') !== -1);
  assert.ok(r.command.indexOf('-loop 0') !== -1);
});

test('speed splits atempo into legal steps', function () {
  assert.equal(C.atempoChain(1.5), 'atempo=1.5');
  assert.equal(C.atempoChain(3), 'atempo=2.0,atempo=1.5');
  assert.equal(C.atempoChain(0.25), 'atempo=0.5,atempo=0.5');
});

test('every recipe builds a command with ffmpeg and an output', function () {
  C.RECIPES.forEach(function (recipe) {
    var values = C.defaults(recipe.id);
    values.input = 'in.mp4';
    var r = C.build(recipe.id, values);
    assert.ok(r.command.indexOf('ffmpeg -i') === 0, recipe.id);
    assert.ok(r.command.length > 20, recipe.id);
    assert.ok(r.output.length > 0, recipe.id);
  });
});

test('CLI prints the command and the notes', function () {
  var out = cp.execFileSync(process.execPath, [path.join(__dirname, 'cli.js'), '--recipe', 'compress', '--in', 'my reel.mp4', '--set', 'target=16', '--set', 'duration=45'], { encoding: 'utf8' });
  assert.ok(out.indexOf("ffmpeg -i 'my reel.mp4'") === 0);
  assert.ok(out.indexOf('note:') !== -1);
});

test('CLI json carries the command, args, notes and warnings', function () {
  var out = cp.execFileSync(process.execPath, [path.join(__dirname, 'cli.js'), '--recipe', 'vertical', '--json'], { encoding: 'utf8' });
  var data = JSON.parse(out);
  assert.equal(data.id, 'vertical');
  assert.ok(Array.isArray(data.args));
  assert.ok(data.command.indexOf('crop=1080:1920') !== -1);
});

test('CLI rejects an unknown recipe', function () {
  var status = 0;
  try {
    cp.execFileSync(process.execPath, [path.join(__dirname, 'cli.js'), '--recipe', 'nope'], { stdio: 'pipe' });
  } catch (e) { status = e.status; }
  assert.equal(status, 2);
});

var failed = 0;
tests.forEach(function (t) {
  try { t[1](); console.log('  ok  ' + t[0]); }
  catch (e) { failed++; console.log('  FAIL ' + t[0] + '\n       ' + e.message); }
});
console.log('\n' + (tests.length - failed) + '/' + tests.length + ' passed');
process.exitCode = failed ? 1 : 0;
