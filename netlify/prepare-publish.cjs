// Gera a pasta publicada pelo Netlify com apenas os assets do site.
// Sem isso, publish = "." expõe testes, funções, docs e package.json.
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const out = path.join(root, 'dist');

const PUBLIC_FILES = ['index.html', 'style.css', 'tailwind.css', 'manifest.json', 'sw.js'];
const PUBLIC_DIRS = ['icons', 'fonts', 'scripts'];

fs.rmSync(out, { recursive: true, force: true });
fs.mkdirSync(out, { recursive: true });

for (const file of PUBLIC_FILES) {
  fs.copyFileSync(path.join(root, file), path.join(out, file));
}
for (const dir of PUBLIC_DIRS) {
  fs.cpSync(path.join(root, dir), path.join(out, dir), { recursive: true });
}

console.log('[publish] dist pronto');
