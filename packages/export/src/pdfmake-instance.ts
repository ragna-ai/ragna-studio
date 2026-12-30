import pdfMake from 'pdfmake';
// pdfmake ships the Roboto bytes, so no font files are needed here.
import vfsFonts from 'pdfmake/build/vfs_fonts.js';

// Fonts and vfs are process-wide state, so register them once here.

export type PdfDocumentDefinition = Parameters<typeof pdfMake.createPdf>[0];
export type PdfContent = PdfDocumentDefinition['content'];

// pdfmake treats a Buffer font source as a remote descriptor and crashes, so fonts go through its untyped vfs.
interface PdfMakeVirtualFileSystem {
  writeFileSync(fileName: string, content: string, encoding: 'base64'): void;
}

interface PdfMakeWithFileSystem {
  sharedVirtualfs: PdfMakeVirtualFileSystem;
}

function hasVirtualFileSystem(instance: object): instance is PdfMakeWithFileSystem {
  return 'sharedVirtualfs' in instance;
}

if (!hasVirtualFileSystem(pdfMake)) {
  throw new Error('pdfmake no longer exposes sharedVirtualfs');
}
const virtualFileSystem = pdfMake.sharedVirtualfs;

const ROBOTO_FONT_FILES = {
  normal: 'Roboto-Regular.ttf',
  bold: 'Roboto-Medium.ttf',
  italics: 'Roboto-Italic.ttf',
  bolditalics: 'Roboto-MediumItalic.ttf',
} as const;

for (const fileName of Object.values(ROBOTO_FONT_FILES)) {
  const base64Content = vfsFonts[fileName];
  if (typeof base64Content !== 'string') {
    throw new Error(`pdfmake vfs_fonts has no base64 entry for ${fileName}`);
  }
  virtualFileSystem.writeFileSync(fileName, base64Content, 'base64');
}

// Courier is built into PDFKit, so it is referenced by name.
pdfMake.setFonts({
  Roboto: ROBOTO_FONT_FILES,
  Courier: {
    normal: 'Courier',
    bold: 'Courier-Bold',
    italics: 'Courier-Oblique',
    bolditalics: 'Courier-BoldOblique',
  },
});

export default pdfMake;
