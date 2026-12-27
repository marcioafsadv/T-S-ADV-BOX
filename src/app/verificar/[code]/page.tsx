'use client';

import { useState, useEffect, use } from 'react';
import { ShieldCheck, CheckCircle2, Clock, AlertTriangle, Loader2, Lock } from 'lucide-react';
import {
  DOC_TYPE_LABELS,
  SIGNER_ROLE_LABELS,
  type SignatureAuditEvent,
  type SignatureDocType,
  type SignerRole,
} from '@/lib/signatureTypes';

interface VerificationResponse {
  verification_code: string;
  title: string;
  doc_type: SignatureDocType;
  status: string;
  document_hash: string;
  final_hash?: string | null;
  created_at: string;
  completed_at?: string | null;
  office_snapshot: {
    office_name: string;
    cnpj?: string;
    oab_society_number?: string;
    logo_url?: string;
  };
  signers: {
    id: string;
    name: string;
    role: SignerRole;
    status: string;
    masked_cpf: string;
    signed_at_br?: string;
    ip_address?: string;
    signer_hash?: string;
    has_selfie?: boolean;
    geolocation?: string | null;
  }[];
  audit_trail: SignatureAuditEvent[];
}

export default function VerifyDocumentPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const { code } = use(params);
  const [data, setData] = useState<VerificationResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/assinador/verify/${encodeURIComponent(code)}`);
        const json = await res.json();
        if (!res.ok) throw new Error(json.error || 'Código não encontrado.');
        setData(json as VerificationResponse);
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [code]);

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 gap-3 text-slate-600">
        <Loader2 className="h-8 w-8 animate-spin text-[#b8975a]" />
        <p className="text-sm font-medium">Consultando autenticidade criptográfica...</p>
      </div>
    );
  }

  if (errorMsg || !data) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-lg p-6 text-center space-y-3">
          <AlertTriangle className="h-10 w-10 text-red-500 mx-auto" />
          <h1 className="text-lg font-serif font-bold text-slate-900">Código Não Encontrado</h1>
          <p className="text-sm text-slate-500">{errorMsg}</p>
        </div>
      </div>
    );
  }

  const isCompleted = data.status === 'assinado';
  const isCancelled = data.status === 'cancelado';

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 pb-14">
      <header className="bg-[#111111] text-white border-b border-[#b8975a]/30">
        <div className="max-w-3xl mx-auto px-4 py-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <ShieldCheck className="h-7 w-7 text-emerald-400" />
            <div>
              <h1 className="text-sm font-serif font-bold text-[#e2c690]">
                Portal Público de Verificação de Assinatura Eletrônica
              </h1>
              <p className="text-[11px] text-slate-400">
                {data.office_snapshot.office_name} • Validação SHA-256 (MP 2.200-2/2001)
              </p>
            </div>
          </div>
          <span className="font-mono text-xs px-3 py-1 rounded-full bg-white/10 text-[#e2c690] border border-[#b8975a]/30">
            {data.verification_code}
          </span>
        </div>
      </header>

      <main className="max-w-3xl mx-auto px-4 py-6 space-y-5">
        {/* Selo de Status */}
        <div
          className={`p-5 rounded-2xl border-2 flex items-start gap-3.5 ${
            isCompleted
              ? 'bg-emerald-50 border-emerald-300 text-emerald-950'
              : isCancelled
                ? 'bg-red-50 border-red-300 text-red-950'
                : 'bg-amber-50 border-amber-300 text-amber-950'
          }`}
        >
          {isCompleted ? (
            <CheckCircle2 className="h-8 w-8 text-emerald-600 shrink-0" />
          ) : isCancelled ? (
            <AlertTriangle className="h-8 w-8 text-red-600 shrink-0" />
          ) : (
            <Clock className="h-8 w-8 text-amber-600 shrink-0" />
          )}
          <div>
            <h2 className="text-base font-serif font-bold">
              {isCompleted
                ? 'Documento Autêntico, Íntegro e 100% Assinado'
                : isCancelled
                  ? 'Envelope Cancelado pelo Escritório'
                  : 'Assinatura Eletrônica em Andamento'}
            </h2>
            <p className="text-xs mt-1">
              <strong>{data.title}</strong> ({DOC_TYPE_LABELS[data.doc_type] || data.doc_type})
            </p>
          </div>
        </div>

        {/* Hashes */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
            <Lock className="h-3.5 w-3.5 text-[#b8975a]" />
            <span>Provas Criptográficas (SHA-256)</span>
          </h3>
          <div>
            <span className="block text-[10px] font-bold uppercase text-slate-400">
              Hash do Documento Original
            </span>
            <code className="block font-mono text-xs bg-slate-50 p-2 rounded-lg border border-slate-200 break-all mt-0.5">
              {data.document_hash}
            </code>
          </div>
          {data.final_hash && (
            <div>
              <span className="block text-[10px] font-bold uppercase text-emerald-700">
                Selo Final (Documento + Todas as Assinaturas)
              </span>
              <code className="block font-mono text-xs bg-emerald-50 text-emerald-950 p-2 rounded-lg border border-emerald-200 break-all mt-0.5">
                {data.final_hash}
              </code>
            </div>
          )}
        </div>

        {/* Signatários */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
            Signatários Validados ({data.signers.length})
          </h3>
          <div className="space-y-2.5">
            {data.signers.map((s) => (
              <div key={s.id} className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 text-xs space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-bold text-slate-900 uppercase">
                    {s.name}{' '}
                    <span className="font-normal normal-case text-slate-500">
                      ({SIGNER_ROLE_LABELS[s.role] || s.role})
                    </span>
                  </span>
                  <span
                    className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                      s.status === 'assinado'
                        ? 'bg-emerald-100 text-emerald-800'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {s.status === 'assinado' ? 'ASSINADO' : 'PENDENTE'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600">
                  CPF/CNPJ: <strong>{s.masked_cpf}</strong>
                  {s.signed_at_br ? ` • Em ${s.signed_at_br}` : ''}
                  {s.ip_address ? ` • IP ${s.ip_address}` : ''}
                  {s.has_selfie ? ' • Selfie validada' : ''}
                </p>
                {s.signer_hash && (
                  <p className="font-mono text-[10px] text-slate-500 break-all">
                    Hash do ato: {s.signer_hash}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Trilha de Auditoria */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3 shadow-xs">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
            Trilha Cronológica de Auditoria
          </h3>
          <div className="divide-y divide-slate-100 text-xs">
            {data.audit_trail.map((ev) => (
              <div key={ev.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <div>
                  <strong className="text-slate-900">{ev.actor}</strong>{' '}
                  <span className="text-slate-600">— {ev.details}</span>
                </div>
                <span className="font-mono text-[10px] text-slate-400 shrink-0">{ev.at_br}</span>
              </div>
            ))}
          </div>
        </div>
      </main>
    </div>
  );
}
