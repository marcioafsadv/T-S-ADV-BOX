import { NextResponse } from 'next/server';
import {
  authenticateLawyerRequest,
  callGeminiGenerateContent,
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

    const result = await callGeminiGenerateContent({
      apiKey,
      preferredModel,
      contents: [{ role: 'user', parts: [{ text: 'Responda apenas OK.' }] }],
      generationConfig: { maxOutputTokens: 8, temperature: 0 },
      timeoutMs: 15000,
    });

    const latencyMs = Date.now() - startedAt;
    const vault = await readConnectorsVault(auth.adminClient, auth.serviceKey);
    vault.gemini.lastTestedAt = new Date().toISOString();
    vault.gemini.lastTestOk = result.ok;
    vault.gemini.lastTestModel = result.model || preferredModel;
    await writeConnectorsVault(auth.adminClient, auth.serviceKey, vault);

    if (!result.ok) {
      return NextResponse.json(
        {
          success: false,
          source,
          latencyMs,
          error: `Falha ao conectar com a API do Gemini (${result.model}): ${(result.error || '').slice(0, 220)}`,
        },
        { status: 502 }
      );
    }

    return NextResponse.json({
      success: true,
      source,
      model: result.model,
      latencyMs,
      message: `Gemini conectado (${result.model}) em ${latencyMs} ms!`,
    });
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : 'Erro ao testar conexão com o Gemini.';
    return NextResponse.json({ success: false, error: msg }, { status: 500 });
  }
}
