/* Inlines src/ into one self-contained HTML file, for static hosting
   (GitHub Pages, Vercel, or publishing as an artifact).
   Run: node build-standalone.js  ->  dist/index.html */

const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, 'src');
const OUT = path.join(__dirname, 'dist');

const read = (f) => fs.readFileSync(path.join(SRC, f), 'utf8');

let html = read('index.html');
const css = read('app.css');
const js = ['data.js', 'parser.js', 'app.js'].map(read).join('\n\n');

html = html
  .replace('<link rel="stylesheet" href="app.css">',
           '<style>\n' + css + '\n</style>')
  .replace(/<script src="data\.js"><\/script>\s*/, '')
  .replace(/<script src="parser\.js"><\/script>\s*/, '')
  .replace('<script src="app.js"></script>',
           '<script>\n' + js + '\n</script>');

fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, 'index.html'), html);

const kb = (fs.statSync(path.join(OUT, 'index.html')).size / 1024).toFixed(1);
console.log('dist/index.html written (' + kb + ' KB, no external requests)');
