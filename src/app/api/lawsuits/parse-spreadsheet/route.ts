import { NextResponse } from 'next/server';
import {
  extractGridFromDelimitedText,
  extractGridFromXlsxBuffer,
  parseLawsuitGrid,
} from '@/lib/spreadsheetLawsuitParser';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  try {
    const contentType = request.headers.get('content-type') || '';

    if (contentType.includes('multipart/form-data')) {
      const formData = await request.formData();
      const file = formData.get('file') as File | null;
      if (!file) {
        return NextResponse.json(
          { success: false, error: 'Nenhum arquivo enviado. Selecione um arquivo Excel (.xlsx) ou CSV (.csv).' },
          { status: 400 }
        );
      }

      if (file.size > 15 * 1024 * 1024) {
        return NextResponse.json(
          { success: false, error: 'Planilha muito grande (máximo 15 MB).' },
          { status: 400 }
        );
      }

      const buf = Buffer.from(await file.arrayBuffer());
      const lower = (file.name || '').toLowerCase();

      // Detecta ZIP PK header (.xlsx)
      const isZip = buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b;

      if (lower.endsWith('.xlsx') || isZip) {
        const grid = extractGridFromXlsxBuffer(buf);
        if (grid.length === 0) {
          return NextResponse.json(
            {
              success: false,
              error: 'Não foi possível ler células desta planilha .xlsx. Tente salvar novamente como .xlsx ou .csv.',
            },
            { status: 422 }
          );
        }
        const summary = parseLawsuitGrid(grid, 'xlsx');
        return NextResponse.json({ success: true, fileName: file.name, ...summary });
      }

      // CSV / TSV / TXT (tenta UTF-8 e faz fallback para Latin-1 se houver caracteres quebrados)
      let text = buf.toString('utf8');
      if (text.includes('\uFFFD')) {
        text = buf.toString('latin1');
      }
      const grid = extractGridFromDelimitedText(text);
      const summary = parseLawsuitGrid(grid, 'csv');
      return NextResponse.json({ success: true, fileName: file.name, ...summary });
    }

    // JSON { text } para colagem direta do Excel / Trello / CSV
    const body = (await request.json().catch(() => ({}))) as { text?: string };
    const rawText = String(body.text || '').trim();
    if (!rawText) {
      return NextResponse.json(
        { success: false, error: 'Cole o conteúdo da planilha ou envie um arquivo .xlsx / .csv.' },
        { status: 400 }
      );
    }

    const grid = extractGridFromDelimitedText(rawText);
    const summary = parseLawsuitGrid(grid, 'text');
    return NextResponse.json({ success: true, fileName: 'Planilha colada', ...summary });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro interno ao processar a planilha de processos.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
