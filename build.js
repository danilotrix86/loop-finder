// Packs everything into one file that opens with a double click: node build.js
const fs = require('fs'), p = f => fs.readFileSync(__dirname + '/' + f, 'utf8');
const img = f => 'data:image/png;base64,' + fs.readFileSync(__dirname + '/vendor/images/' + f).toString('base64');
const css = p('vendor/leaflet.css').replace(/url\(images\/([\w-]+\.png)\)/g, (_, f) => `url(${img(f)})`);
const js = f => `<script>\n${p(f).replace(/<\/script/g, '<\\/script').replace(/\/\/# sourceMappingURL.*/, '')}\n</script>`;
let h = p('src/index.html')
  .replace('<link rel="stylesheet" href="../vendor/leaflet.css">', () => `<style>\n${css}\n</style>`)
  .replace('<link rel="stylesheet" href="style.css">', () => `<style>\n${p('src/style.css')}</style>`)
  .replace(/<script src="([^"]+)"><\/script>/g, (_, f) => js(f.startsWith('../') ? f.slice(3) : 'src/' + f));
fs.mkdirSync(__dirname + '/dist', { recursive: true }); fs.writeFileSync(__dirname + '/dist/loop-finder.html', h);
fs.writeFileSync(__dirname + '/index.html', h);  // the copy GitHub Pages serves
console.log('dist/loop-finder.html', Math.round(h.length / 1024) + ' KB');
