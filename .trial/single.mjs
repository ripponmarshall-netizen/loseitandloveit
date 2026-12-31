// One file: the built trial with its script and styles written in.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs'
const [dir, out] = process.argv.slice(2)
const files = readdirSync(`${dir}/assets`)
const get = (ext) => readFileSync(`${dir}/assets/${files.find((f) => f.endsWith(ext))}`, 'utf8')
const js = get('.js').replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--')
let html = readFileSync(`${dir}/index.html`, 'utf8')
html = html.replace(/<script type="module"[^>]*><\/script>/, '').replace(/<link rel="(stylesheet|manifest|icon|apple-touch-icon)"[^>]*>/g, '')
html = html.replace('</head>', () => `<style>${get('.css')}</style></head>`).replace('</body>', () => `<script type="module">${js}</script></body>`)
html = html.replace(/<title>[^<]*<\/title>/, '<title>Mimi\u2019s fresh look (trial)</title>')
writeFileSync(out, html)
