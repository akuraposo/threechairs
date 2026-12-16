import { describe, expect, it } from 'vitest'
import { sourceText } from '../lib/source-text'

describe('sourceText', () => {
  it('drops the Telegram HTML subset the API stores', () => {
    expect(sourceText('<b>BTC</b> closed <i>green</i>')).toBe('BTC closed green')
    expect(sourceText('<a href="https://x.com/serenity">serenity</a> says long')).toBe(
      'serenity says long',
    )
    expect(sourceText('<tg-spoiler>secret</tg-spoiler>')).toBe('secret')
  })

  it('decodes entities exactly once, so &amp;lt; stays escaped text', () => {
    expect(sourceText('BTC &amp; ETH')).toBe('BTC & ETH')
    expect(sourceText('a &amp;lt; b')).toBe('a &lt; b')
    expect(sourceText('&quot;long&quot; &apos;short&apos;')).toBe('"long" \'short\'')
  })

  it('decodes numeric entities', () => {
    expect(sourceText('&#39;quoted&#39;')).toBe("'quoted'")
    expect(sourceText('&#x27;quoted&#x27;')).toBe("'quoted'")
    expect(sourceText('&#128200;')).toBe('📈')
  })

  it('leaves invalid code points and unknown names untouched', () => {
    expect(sourceText('&#0;')).toBe('&#0;')
    expect(sourceText('&#xD800;')).toBe('&#xD800;')
    expect(sourceText('&#x110000;')).toBe('&#x110000;')
    expect(sourceText('&madeupentity;')).toBe('&madeupentity;')
  })

  it('turns a line break into a space instead of gluing the words together', () => {
    expect(sourceText('entry<br>target printed')).toBe('entry target printed')
    expect(sourceText('entry<br/>target printed')).toBe('entry target printed')
    expect(sourceText('entry</p><p>target printed')).toBe('entry target printed')
    expect(sourceText('one</div>two</li>three')).toBe('one two three')
  })

  it('decodes the typography the source actually emits', () => {
    expect(sourceText('BTC&nbsp;&mdash;&nbsp;long')).toBe('BTC — long')
    expect(sourceText('up 3&ndash;5% &middot; done')).toBe('up 3–5% · done')
    expect(sourceText('wait&hellip;')).toBe('wait…')
    expect(sourceText('&ldquo;quote&rdquo;')).toBe('“quote”')
  })

  it('keeps a bare angle bracket that is not a tag', () => {
    expect(sourceText('a < b and c > d')).toBe('a < b and c > d')
    expect(sourceText('BTC &gt; 100k')).toBe('BTC > 100k')
  })

  it('never returns markup for the renderer to interpret', () => {
    const hostile = '<script>alert(1)</script><img src=x onerror=alert(1)>&lt;b&gt;'
    expect(sourceText(hostile)).toBe('alert(1)<b>')
  })
})
