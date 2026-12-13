const assert = require('node:assert/strict')
const { test } = require('node:test')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const context = { window: {}, TextEncoder, TextDecoder, Uint8Array, atob, btoa, Blob }
vm.runInNewContext(fs.readFileSync(path.join(__dirname, '..', 'archive.js'), 'utf8'), context)
const archive = context.window.HandbookArchive

test('stored text and Base64 text are readable without changing original bytes', () => {
  const text = '{"說明":"其他電腦也能閱讀", "html":"<script>alert(1)</script>"}'
  for (const file of [archive.readFile('settings.local.json', new TextEncoder().encode(text)), { name: 'settings.conf', encoding: 'base64', content: archive.toBase64(new TextEncoder().encode(text)) }]) {
    assert.equal(archive.textContent(file), text)
    assert.deepEqual(Buffer.from(archive.fileBytes(file)), Buffer.from(text))
    assert.equal(archive.textContent(JSON.parse(JSON.stringify(file))), text)
  }
  assert.equal(archive.textContent({ encoding: 'base64', content: 'AP8=' }), null)
  assert.equal(archive.textContent(undefined), null)
})

test('legacy placeholder documents display saved originals and attached text safely', () => {
  const elements = Object.fromEntries(['detail-body', 'document-render', 'toggle-raw'].map(id => [id, {}]))
  const app = fs.readFileSync(path.join(__dirname, '..', 'app.js'), 'utf8')
  const render = app.slice(app.indexOf('  function renderContent(i) {'), app.indexOf('  function inline(s) {'))
  const scope = { window: context.window, $: id => elements[id], escape: text => String(text).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;'), markdown: text => text, relatedSection: () => '', sources: () => '' }
  vm.runInNewContext(render + '\nthis.renderContent = renderContent', scope)
  scope.renderContent({ fileOnly: true, content: '原始附件，請下載查看。', rawFile: { name: 'settings.local.json', content: '{"value":"<script>"}' }, attachments: [{ name: 'notes.txt', content: '附件全文' }] })
  assert.match(elements['document-render'].innerHTML, /&lt;script&gt;/)
  assert.match(elements['document-render'].innerHTML, /附件全文/)
  assert.doesNotMatch(elements['document-render'].innerHTML, /請下載查看|<script>/)
})
