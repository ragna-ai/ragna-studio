import { describe, expect, it } from 'vitest';
import { filesToAttachFromPaste } from '~/features/chat/lib/pasted-files';

const png = new File(['x'], 'image.png', { type: 'image/png' });

describe('filesToAttachFromPaste', () => {
  it('drops the picture Word puts next to copied text', () => {
    const wordHtml = `<html xmlns:o="urn:schemas-microsoft-com:office:office">
      <head><style>p.MsoNormal { margin: 0 }</style></head>
      <body><!--StartFragment--><p class="MsoNormal">Hello world</p><!--EndFragment--></body>
    </html>`;

    expect(filesToAttachFromPaste([png], wordHtml)).toEqual([]);
  });

  it('keeps an image copied from a browser', () => {
    const html = `<meta charset="utf-8"><img src="https://example.com/a.png">`;

    expect(filesToAttachFromPaste([png], html)).toEqual([png]);
  });

  it('keeps files pasted without HTML', () => {
    expect(filesToAttachFromPaste([png], '')).toEqual([png]);
  });

  it('treats HTML with only whitespace entities as empty', () => {
    expect(filesToAttachFromPaste([png], '<p>&nbsp;</p>')).toEqual([png]);
  });

  it('drops the picture Excel puts next to copied cells', () => {
    const excelHtml = '<table><tr><td>Revenue</td><td>42</td></tr></table>';

    expect(filesToAttachFromPaste([png], excelHtml)).toEqual([]);
  });

  it('keeps an image from Word or Outlook whose HTML holds only empty paragraphs', () => {
    const html = `<!--[if gte vml 1]><v:imagedata src="image001.png"/><![endif]-->
      <p class="MsoNormal"><img src="image001.png"><o:p>&nbsp;</o:p></p>`;

    expect(filesToAttachFromPaste([png], html)).toEqual([png]);
  });

  it('does not mistake a header element for the document head', () => {
    const html = '<header>Release notes</header>';

    expect(filesToAttachFromPaste([png], html)).toEqual([]);
  });

  it('ignores the text of a script element', () => {
    const html = '<img src="a.png"><script>track("paste")</script>';

    expect(filesToAttachFromPaste([png], html)).toEqual([png]);
  });
});
