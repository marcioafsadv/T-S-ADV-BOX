import { NextResponse } from 'next/server';
import {
  authenticateLawyerRequest,
  readConnectorsVault,
  resolveActiveGeminiConfig,
  writeConnectorsVault,
} from '@/lib/connectorsServer';

export const runtime = 'nodejs';

export async function POST(request: Request) {
  const auth = await authenticateLawyerRequest(request);
  if (!auth.ok) {
    return NextResponse.json({ error: auth.error }, { status: auth.status });
  }

  try {
    const startedAt = Date.now();
    const { apiKey, source, preferredModel } = await resolveActiveGeminiConfig();

    if (!apiKey) {
      return NextResponse.json(
        {
          success: false,
          error:
            'Nenhuma chave Gemini configurada (nem no servidor Vercel nem chave própria do escritório).',
        },
        { status: 400 }
      );
    }

    const candidates = Array.from(
      new Set([preferredModel, 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-3.0-flash'])
    ).filter(Boolean);

    let okModel: string | null = null;
    let lastError = '';

    for (const model of candidates) {
      const cleanId = model.replace(/^models\//, '');
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(cleanId)}:generateContent`;
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: 'Responda apenas OK.' }] }],
          generationConfig: { maxOutputTokens: 8, temperature: 0 },
        }),
        signal: AbortSignal.timeout(15000),
      });

      if (res.ok) {
        okModel = cleanId;
        break;
      }
      lastError = await res.text().catch(() => `HTTP ${res.status}`);
      if (res.status !== 404) break;
    }

    const latencyMs = Date.now() - startedAt;
    const vault = await readConnectorsVault(auth.adminClient, auth.serviceKey);
    vault.gemini.lastTestedAt = new Date().toISOString();
    vault.gemini.lastTestOk = Boolean(okModel);
    vault.gemini.lastTestModel = okModel || preferredModel;
    await writeConnectorsVault(auth.adminClient, auth.serviceKey, vault);

    if (!okModel) {
      return NextResponse.json(
        {
          success: false,
          source,
          latencyMs,
          error: `Falha ao conectar com a API do Gemini: ${lastError.slice(0, 220)}`,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      source,
      model: okModel,
      latencyMs,
      message: `Gemini conectado (${okModel}) em ${latencyMs} ms!`,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro ao testar conexão com o Gemini.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
