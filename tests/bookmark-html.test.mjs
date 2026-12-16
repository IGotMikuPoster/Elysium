import assert from 'node:assert/strict'
import { test } from 'node:test'
import { exportBookmarkHTML, parseBookmarkHTML } from '../src/bookmark-html.ts'
import { loadBookmarks } from '../src/bookmark-model.ts'

test('Chrome and Edge exports retain nested lists, empty folders and root links', () => {
  const parsed = parseBookmarkHTML(`\uFEFF<!DOCTYPE NETSCAPE-Bookmark-file-1>
    <META HTTP-EQUIV="Content-Type" CONTENT="text/html; charset=UTF-8">
    <TITLE>Bookmarks</TITLE><H1>Bookmarks</H1>
    <DL><p>
      <DT><H3 PERSONAL_TOOLBAR_FOLDER="true" ADD_DATE="123"> Favorites &amp; more </H3>
      <DL><p>
        <DT><H3>日本語</H3>
        <DL><p>
          <DT><A HREF="https://EXAMPLE.test:443/a?x=1&amp;y=2" ICON="data:image/png;base64,abc">Caf&#233; <b>guide</b></A>
        </DL><p>
        <DT><H3>Empty</H3><DL><p></DL><p>
        <DT><A HREF="https://news.test"> </A>
      </DL><p>
      <DT><A HREF="http://root.test/#section">Root</A>
    </DL><p>`)
  assert.deepEqual(parsed, {
    bookmarks: [
      { url: 'https://example.test/a?x=1&y=2', title: 'Café guide', folder: ['Favorites & more', '日本語'] },
      { url: 'https://news.test/', title: 'news.test', folder: ['Favorites & more'] },
      { url: 'http://root.test/#section', title: 'Root' },
    ],
    bookmarkFolders: [['Favorites & more'], ['Favorites & more', '日本語'], ['Favorites & more', 'Empty']],
    skipped: 0,
    duplicates: 0,
  })
})

test('Firefox descriptions become notes without treating inline links as bookmarks', () => {
  const { bookmarks, bookmarkFolders } = parseBookmarkHTML(`<h1>Bookmarks Menu</h1>
    <dl><p><dt><h3 bookmarks_menu="true">Research</h3>
    <dd>Folder description
    <dl><p><dt><a href='https://reading.test' tags='hello'>Reading</a>
    <dd>First &amp; second<br>See <a href='https://elsewhere.test'>more</a>
    <hr><dt><a href=https://next.test data-elysium-note="Original">Next</a>
    <dd>Other description</dl><p>
    <dt><h3>Research</h3><dl></dl></dl>`)
  assert.deepEqual(bookmarkFolders, [['Research']])
  assert.deepEqual(bookmarks, [
    {
      url: 'https://reading.test/',
      title: 'Reading',
      folder: ['Research'],
      note: 'First & second\nSee more',
    },
    { url: 'https://next.test/', title: 'Next', folder: ['Research'], note: 'Original' },
  ])
})

test('only web links without credentials are imported and the first normalized URL wins', () => {
  const parsed = parseBookmarkHTML(`
    <a href="https://irrelevant.test">Outside the bookmark list</a>
    <DL><p><DT><A HREF="https://FIRST.test:443/x/..">First</A>
    <DT><H3>Later</H3><DL>
      <DT><A HREF="https://first.test/">Duplicate</A><DD>Do not attach to first
      <DT><A HREF="https://first.test/#part">Fragment</A>
      <DT><A HREF="javascript:alert(1)">Script</A>
      <DT><A HREF="file:///C:/test">File</A>
      <DT><A HREF="data:text/html,test">Data</A>
      <DT><A HREF="https://name:pass&#64;example.test">Credentials</A>
      <DT><A HREF="https://name@example.test">Username</A>
      <DT><A HREF="/relative">Relative</A>
      <DT><A>No address</A>
    </DL></DL>`)
  assert.equal(parsed.skipped, 7)
  assert.equal(parsed.duplicates, 1)
  assert.deepEqual(parsed.bookmarks, [
    { url: 'https://first.test/', title: 'First' },
    { url: 'https://first.test/#part', title: 'Fragment', folder: ['Later'] },
  ])
})

test('script, style and inert markup do not contribute links, titles or descriptions', () => {
  const fake = '<dt><a href="https://fake.test">Fake</a>'
  const { bookmarks } = parseBookmarkHTML(`<dl>
    <!-- ${fake} --><script>${fake}</script><style>${fake}</style>
    <template><dl>${fake}</dl></template><noscript>${fake}</noscript>
    <dt><a href="https://valid.test">A<script>text</script><style>body{}</style>B</a>
    <dd>Keep<template>ignored</template> me</dl>`)
  assert.deepEqual(bookmarks, [{ url: 'https://valid.test/', title: 'AB', note: 'Keep me' }])
})

test('UTF-8 export escapes user data and round-trips favorites, notes and empty folders', () => {
  const library = {
    bookmarkFolders: [['Music & art'], ['Music & art', '<Live>'], ['🎵']],
    bookmarks: [
      { url: 'https://start.test/', title: 'Start here' },
      {
        url: 'https://music.test/search?a=1&b=2',
        title: 'Café </A><script>title</script>',
        folder: ['Music & art', '<Live>'],
        favorite: true,
        note: `'single' "double" & <tag>\nSecond line`,
      },
    ],
  }
  const html = exportBookmarkHTML(library)
  assert.match(html, /^<!DOCTYPE NETSCAPE-Bookmark-file-1>\n<META [^>]+charset=UTF-8/)
  assert.match(html, /HREF="https:\/\/music\.test\/search\?a=1&amp;b=2"/)
  assert.match(html, /data-elysium-favorite="true"/)
  assert.match(
    html,
    /data-elysium-note="&#39;single&#39; &quot;double&quot; &amp; &lt;tag&gt;&#10;Second line"/,
  )
  assert.doesNotMatch(html, /<script>|<Live>|<tag>/)
  const parsed = parseBookmarkHTML(html)
  assert.deepEqual(parsed, { ...library, skipped: 0, duplicates: 0 })
  assert.deepEqual(loadBookmarks(JSON.parse(JSON.stringify(parsed))), library)
  parsed.bookmarks[1].folder.pop()
  assert.deepEqual(parsed.bookmarkFolders, library.bookmarkFolders)
})

test('export derives missing folder parents and omits malformed URLs', () => {
  const html = exportBookmarkHTML({
    bookmarks: [
      { url: 'javascript:alert(1)', title: 'Script' },
      { url: 'https://name:secret@example.test', title: 'Private' },
      { url: 'https://valid.test/', title: 'Valid', folder: ['__proto__', 'A/B'] },
    ],
    bookmarkFolders: [],
  })
  assert.doesNotMatch(html, /javascript|secret/)
  const parsed = parseBookmarkHTML(html)
  assert.deepEqual(parsed.bookmarkFolders, [['__proto__'], ['__proto__', 'A/B']])
  assert.equal(parsed.bookmarks.length, 1)
})

test('label and depth limits preserve links and unwind to the correct parent', () => {
  const nesting = Array.from({ length: 14 }, (_, i) => `<dt><h3>${i}${'x'.repeat(90)}</h3><dl><p>`).join('')
  const parsed = parseBookmarkHTML(`<dl>${nesting}
    <dt><a href="https://deep.test/" data-elysium-note="${'y'.repeat(600)}">${'x'.repeat(300)}</a>
    ${'</dl><p>'.repeat(14)}<dt><a href="https://top.test/"> Top </a></dl>`)
  assert.equal(parsed.bookmarkFolders.length, 12)
  assert.equal(parsed.bookmarks[0].folder.length, 12)
  assert.ok(parsed.bookmarks[0].folder.every((name) => name.length === 80))
  assert.equal(parsed.bookmarks[0].title, 'x'.repeat(256))
  assert.equal(parsed.bookmarks[0].note, 'y'.repeat(500))
  assert.deepEqual(parsed.bookmarks[1], { title: 'Top', url: 'https://top.test/' })
})

test('loose entries and omitted closing tags are handled without mixing titles', () => {
  const { bookmarks } = parseBookmarkHTML('<dt><a href=https://a.test>One<dt><a href=https://b.test>Two')
  assert.deepEqual(bookmarks, [
    { url: 'https://a.test/', title: 'One' },
    { url: 'https://b.test/', title: 'Two' },
  ])
})

test('very long input and character references are bounded without losing following entries', () => {
  const padding = ' '.repeat(500_000)
  const parsed = parseBookmarkHTML(`<dl><dt><a href="https://first.test/" icon="${padding}"
      data-elysium-note="${padding}A&#13;&#10;B">${padding}&#x1F3B5; &amp;amp;</a>
    <dt><a href="https://empty.test/">${padding}</a>
    <dt><a href="https://long.test/${'中'.repeat(2000)}">Too long when encoded</a>
    <dt><a href="https://last.test/">Last</a></dl>`)
  assert.equal(parsed.skipped, 1)
  assert.deepEqual(parsed.bookmarks, [
    { title: '🎵 &amp;', url: 'https://first.test/', note: 'A\nB' },
    { title: 'empty.test', url: 'https://empty.test/' },
    { title: 'Last', url: 'https://last.test/' },
  ])
})

test('full-size libraries with sibling </DL><p> separators import at the exact limits', () => {
  const bookmarkFolders = Array.from({ length: 2_000 }, (_, i) => [String(i)])
  const bookmarks = Array.from({ length: 20_000 }, (_, i) => ({
    url: `https://links.test/${i}`,
    title: String(i),
    folder: bookmarkFolders[Math.floor(i / 10)],
  }))
  const parsed = parseBookmarkHTML(exportBookmarkHTML({ bookmarks, bookmarkFolders }))
  assert.equal(parsed.bookmarkFolders.length, 2_000)
  assert.equal(parsed.bookmarks.length, 20_000)
  assert.deepEqual(parsed.bookmarks.at(-1), bookmarks.at(-1))
})

test('too many bookmarks or folders and excessive HTML nesting fail before returning partial results', () => {
  const links = Array.from({ length: 20_001 }, (_, i) => `<dt><a href=https://links.test/${i}>${i}</a>`).join(
    '',
  )
  const folders = Array.from({ length: 2_001 }, (_, i) => `<dt><h3>${i}</h3><dl></dl>`).join('')
  assert.throws(() => parseBookmarkHTML(`<dl>${links}</dl>`), /20,000 bookmarks/)
  assert.throws(() => parseBookmarkHTML(`<dl>${folders}</dl>`), /2,000 folders/)
  assert.throws(() => parseBookmarkHTML('<dl>'.repeat(300)), /nested HTML tags/)
})

test('legacy libraries above the import limits can still be exported in full', () => {
  const url = 'https://long.test/' + '中'.repeat(2000)
  const bookmarks = Array.from({ length: 20_000 }, (_, i) => ({
    title: String(i),
    url: `https://links.test/${i}`,
  }))
  bookmarks.push({ title: 'Legacy', url })
  const bookmarkFolders = Array.from({ length: 2_001 }, (_, i) => [String(i)])
  const html = exportBookmarkHTML({ bookmarks, bookmarkFolders })
  assert.ok(html.includes(`HREF="${url}">Legacy</A>`))
  assert.equal(html.match(/<DT><A /g).length, 20_001)
  assert.equal(html.match(/<DT><H3>/g).length, 2_001)
})
