// Run without Node (macOS): QT_DIR=$PWD osascript -l JavaScript tests/jsc.js
var read = function (p) { return ObjC.unwrap($.NSString.stringWithContentsOfFileEncodingError($(p), $.NSUTF8StringEncoding, null)); };
var base = ObjC.unwrap($.NSProcessInfo.processInfo.environment.objectForKey('QT_DIR'));
var require = function () {};
var path = { join: function () { return ''; } };
['boards', 'data', 'cli', 'bbl', 'blackbox', 'tune', 'setup', 'extras'].forEach(function (f) { eval(read(base + '/js/' + f + '.js')); });
var FPV = this.FPV;
eval(read(base + '/tests/firmware-names.js'));
var src = read(base + '/tests/run.js')
  .replace(/^.*require\(.*$/mg, '')
  .replace("const assert = require('assert');", '')
  .replace('const FPV = globalThis.FPV;', '');
var assert = function (c, m) { if (!c) throw new Error('FAIL: ' + (m || '')); };
assert.strictEqual = function (a, b, m) { if (a !== b) throw new Error('FAIL: ' + a + ' !== ' + b + (m ? ' (' + m + ')' : '')); };
assert.notStrictEqual = function (a, b) { if (a === b) throw new Error('FAIL: notStrictEqual ' + a); };
var out = '';
var console_log = function (x) { out = x; };
src = src.replace('console.log(', 'console_log(');
eval(src);
out;
