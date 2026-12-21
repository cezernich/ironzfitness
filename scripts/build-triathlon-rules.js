// Copies sources-of-truth/triathlon/triathlon-rules.json into a script the browser can load.
// Run after every rules change: node scripts/build-triathlon-rules.js
// tests/triathlon-plan.test.js fails if the two ever differ.
'use strict';
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const render = () => '// GENERATED from sources-of-truth/triathlon/triathlon-rules.json. Do not edit.\n' +
  '// Rebuild with: node scripts/build-triathlon-rules.js\n' +
  'window.TRIATHLON_RULES = ' + JSON.stringify(JSON.parse(fs.readFileSync(path.join(root, 'sources-of-truth/triathlon/triathlon-rules.json'), 'utf8'))) + ';\n';
if (require.main === module) fs.writeFileSync(path.join(root, 'js/triathlon-rules.js'), render());
module.exports = { render };
