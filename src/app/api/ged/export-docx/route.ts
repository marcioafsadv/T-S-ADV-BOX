import { NextResponse } from 'next/server';
import { generateDocxFromOfficialTemplate } from '@/lib/docxTemplateEngine';

function safeDownloadName(title: string): string {
  const clean = String(title || 'Peticao_Torres_Silva')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9 _-]+/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 80);
  return `${clean || 'Peticao_Torres_Silva'}.docx`;
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const title = String(body?.title || 'Peticao_Torres_Silva');
    const content = String(body?.content || '');
    const includePetitionClosing = body?.includePetitionClosing !== false;

    const docxBuffer = generateDocxFromOfficialTemplate(content, {
      includePetitionClosing,
    });
    const filename = safeDownloadName(title);

    return new NextResponse(new Uint8Array(docxBuffer), {
      status: 200,
      headers: {
        'Content-Type':
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        'Content-Disposition': `attachment; filename="${filename}"`,
        'Cache-Control': 'no-store',
      },
    });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : 'Erro ao gerar arquivo .docx timbrado.';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
