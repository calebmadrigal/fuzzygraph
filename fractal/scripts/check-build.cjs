const { readFileSync, readdirSync } = require('node:fs');
const html = readFileSync('dist/index.html', 'utf8');
const assets = readdirSync('dist');
if (assets.length !== 1 || assets[0] !== 'index.html' ||
    /<script\b[^>]*\bsrc\s*=|<link\b[^>]*(?:stylesheet|modulepreload)|@import\s*["']/i.test(html)) {
    throw new Error('Expected one standalone HTML file with inline application code and styles.');
}
if (!html.includes('FuzzyGraph / Fractal') || !html.includes('savedProject') || !html.includes('Zoom Flight')) {
    throw new Error('The standalone application is incomplete.');
}
console.log('Verified single-file build (' + (Buffer.byteLength(html) / 1024).toFixed(1) + ' KiB).');
