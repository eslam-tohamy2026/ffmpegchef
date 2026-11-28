#!/usr/bin/env node
/* ffmpegchef CLI - print the ffmpeg command for a job. No dependencies. */
'use strict';
var C = require('./app.js');

var HELP = [
  'ffmpegchef ' + C.VERSION + ' - build the ffmpeg command you actually need',
  '',
  'Usage: node cli.js --recipe <id> [options]',
  '',
  'Recipes: ' + C.RECIPES.map(function (r) { return r.id; }).join(', '),
  '',
  'Options:',
  '  --in <file>          input file (default input.mp4)',
  '  --out <file>         output file',
  '  --recipe <id>        which job (default compress)',
  '  --set key=value      set a recipe field, repeatable',
  '  --shell <bash|powershell>  quoting style (default bash)',
  '  --json               machine readable output',
  '  --list               list the recipes and their fields',
  '  --help, --version',
  '',
  'Examples:',
  '  node cli.js --recipe compress --in "my reel.mp4" --set target=16 --set duration=45',
  '  node cli.js --recipe loudness --set mode=accurate --json',
  '  node cli.js --recipe concat --set list=list.txt',
  '  node cli.js --recipe convert --in clip.mov --set crf=18 --shell powershell'
].join('\n');

function val(argv, name) { var i = argv.indexOf(name); return i === -1 ? null : argv[i + 1]; }

function main(argv) {
  if (!argv.length || argv.indexOf('--help') !== -1 || argv.indexOf('-h') !== -1) {
    process.stdout.write(HELP + '\n'); return 0;
  }
  if (argv.indexOf('--version') !== -1) { process.stdout.write('ffmpegchef ' + C.VERSION + '\n'); return 0; }
  if (argv.indexOf('--list') !== -1) {
    C.RECIPES.forEach(function (r) {
      process.stdout.write(r.id + '  -  ' + r.label + '\n');
      r.fields.forEach(function (f) {
        process.stdout.write('    ' + f.k + ' (' + f.type + ', default ' + f.def + ')\n');
      });
    });
    return 0;
  }

  var shell = val(argv, '--shell') || 'bash';
  if (shell !== 'bash' && shell !== 'powershell') {
    process.stderr.write('ffmpegchef: unknown shell "' + shell + '". Use bash or powershell.\n');
    return 2;
  }

  var takesValue = ['--in', '--out', '--recipe', '--set', '--shell'];
  var positional = [];
  var sets = {};
  for (var k = 0; k < argv.length; k++) {
    if (argv[k] === '--set') {
      var pair = String(argv[k + 1] || '');
      var eq = pair.indexOf('=');
      if (eq > 0) sets[pair.slice(0, eq)] = pair.slice(eq + 1);
      k++; continue;
    }
    if (takesValue.indexOf(argv[k]) !== -1) { k++; continue; }
    if (argv[k].charAt(0) !== '-') positional.push(argv[k]);
  }

  var id = val(argv, '--recipe') || 'compress';
  if (!C.RECIPES.some(function (r) { return r.id === id; })) {
    process.stderr.write('ffmpegchef: unknown recipe "' + id + '". Try --list.\n');
    return 2;
  }
  var values = C.defaults(id);
  Object.keys(sets).forEach(function (k2) { values[k2] = sets[k2]; });
  values.input = val(argv, '--in') || positional[0] || 'input.mp4';
  if (val(argv, '--out')) values.output = val(argv, '--out');

  var result = C.build(id, values, { shell: shell });
  if (argv.indexOf('--json') !== -1) {
    process.stdout.write(JSON.stringify(result, null, 2) + '\n');
  } else {
    result.commands.forEach(function (cmd, i) {
      if (result.commands.length > 1) process.stdout.write('Step ' + (i + 1) + ' of ' + result.commands.length + ':\n');
      process.stdout.write(cmd + '\n');
    });
    result.notes.forEach(function (n) { process.stdout.write('  note: ' + n + '\n'); });
    result.warnings.forEach(function (w) { process.stdout.write('  careful: ' + w + '\n'); });
  }
  return 0;
}

process.exitCode = main(process.argv.slice(2));
