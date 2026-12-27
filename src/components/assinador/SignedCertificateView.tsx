'use client';

import { ShieldCheck, CheckCircle2, Clock, ExternalLink } from 'lucide-react';
import PaginatedDocumentView, {
  type RenderableSigner,
} from '@/components/assinador/PaginatedDocumentView';
import {
  DOC_TYPE_LABELS,
  SIGNER_ROLE_LABELS,
  getQrCodeImageUrl,
  maskCpfCnpj,
  type SignatureAuditEvent,
  type SignatureDocType,
  type SignatureSigner,
} from '@/lib/signatureTypes';
import type { OfficeSettings } from '@/lib/types';

interface SignedCertificateViewProps {
  verificationCode: string;
  title: string;
  docType: SignatureDocType;
  status: string;
  documentText?: string | null;
  pdfDataUrl?: string | null;
  pdfFilename?: string | null;
  documentHash: string;
  finalHash?: string | null;
  office: Partial<OfficeSettings>;
  signers: Array<
    RenderableSigner &
      Pick<SignatureSigner, 'ip_address' | 'signer_hash' | 'selfie_image' | 'geolocation'>
  >;
  auditTrail: SignatureAuditEvent[];
  verifyUrl: string;
}

export default function SignedCertificateView({
  verificationCode,
  title,
  docType,
  status,
  documentText,
  pdfDataUrl,
  pdfFilename,
  documentHash,
  finalHash,
  office,
  signers,
  auditTrail,
  verifyUrl,
}: SignedCertificateViewProps) {
  const officeName = office.office_name || 'TORRES & SILVA ADVOGADOS ASSOCIADOS';

  return (
    <div className="print-only-document space-y-6">
      {/* PÁGINAS A4 DO DOCUMENTO TIMBRADO COM ASSINATURAS POSICIONADAS E RUBRICAS POR PÁGINA */}
      {documentText && (
        <PaginatedDocumentView
          documentText={documentText}
          office={office}
          existingSigners={signers}
          interactive={false}
        />
      )}

      {!documentText && pdfDataUrl && (
        <div className="no-print bg-white rounded-xl border border-slate-200 p-4 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="font-bold text-slate-800">
              Documento PDF Anexado: {pdfFilename || title}
            </span>
            <a
              href={pdfDataUrl}
              download={pdfFilename || `${verificationCode}.pdf`}
              className="inline-flex items-center gap-1 font-bold text-blue-600 hover:underline"
            >
              <span>Baixar PDF Original</span>
              <ExternalLink className="h-3.5 w-3.5" />
            </a>
          </div>
          <iframe
            src={pdfDataUrl}
            title={title}
            className="w-full h-[520px] rounded-lg border border-slate-200"
          />
        </div>
      )}

      {/* FOLHA OFICIAL DO CERTIFICADO / MANIFESTO DE ASSINATURA ELETRÔNICA */}
      <div className="bg-white text-slate-900 rounded-xl border-2 border-slate-800/80 p-6 sm:p-8 space-y-5 shadow-sm break-before-page">
        {/* Cabeçalho do Manifesto */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-4 border-b-2 border-slate-900">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-widest px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300">
              <ShieldCheck className="h-3.5 w-3.5" />
              <span>Manifesto de Assinatura Eletrônica</span>
            </div>
            <h2 className="text-lg font-serif font-bold text-slate-900 uppercase">
              Certificado de Autenticidade &amp; Trilha de Auditoria
            </h2>
            <p className="text-xs text-slate-600">
              Emitido por <strong>{officeName}</strong>
              {office.cnpj ? ` • CNPJ ${office.cnpj}` : ''}
              {office.oab_society_number ? ` • OAB/SP ${office.oab_society_number}` : ''}
            </p>
          </div>

          {/* QR Code de Verificação Pública */}
          <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 border border-slate-200 shrink-0">
            <img
              src={getQrCodeImageUrl(verifyUrl)}
              alt={`QR Code de verificação ${verificationCode}`}
              className="h-20 w-20 rounded bg-white p-1 border border-slate-200"
            />
            <div className="text-[10px] space-y-0.5">
              <span className="block uppercase font-bold text-slate-500">Código Verificador</span>
              <span className="block font-mono text-sm font-extrabold text-slate-900">
                {verificationCode}
              </span>
              <span className="block text-slate-500 max-w-[140px] leading-tight">
                Escaneie ou acesse /verificar/{verificationCode}
              </span>
            </div>
          </div>
        </div>

        {/* Resumo Criptográfico */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs bg-slate-50 p-4 rounded-xl border border-slate-200">
          <div>
            <span className="block text-[10px] uppercase font-bold text-slate-500">Documento</span>
            <span className="font-bold text-slate-900">{title}</span>
            <span className="block text-[11px] text-slate-500">{DOC_TYPE_LABELS[docType] || docType}</span>
          </div>
          <div>
            <span className="block text-[10px] uppercase font-bold text-slate-500">Status do Envelope</span>
            <span className="inline-flex items-center gap-1 font-bold uppercase text-emerald-700">
              {status === 'assinado' ? (
                <>
                  <CheckCircle2 className="h-3.5 w-3.5" /> Concluído (100% Assinado)
                </>
              ) : (
                <>
                  <Clock className="h-3.5 w-3.5 text-amber-600" /> {status}
                </>
              )}
            </span>
          </div>
          <div className="md:col-span-2">
            <span className="block text-[10px] uppercase font-bold text-slate-500">
              Hash Criptográfico SHA-256 (Documento Original)
            </span>
            <code className="block font-mono text-[11px] text-slate-800 break-all bg-white px-2 py-1 rounded border border-slate-200 mt-0.5">
              {documentHash}
            </code>
          </div>
          {finalHash && (
            <div className="md:col-span-2">
              <span className="block text-[10px] uppercase font-bold text-emerald-700">
                Selo Final SHA-256 (Documento + Assinaturas + Auditoria)
              </span>
              <code className="block font-mono text-[11px] text-emerald-900 break-all bg-emerald-50 px-2 py-1 rounded border border-emerald-200 mt-0.5">
                {finalHash}
              </code>
            </div>
          )}
        </div>

        {/* Tabela de Signatários e Evidências */}
        <div className="space-y-2.5">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
            Signatários &amp; Evidências Técnicas
          </h3>
          <div className="space-y-2.5">
            {signers.map((s) => (
              <div
                key={s.id}
                className="p-3.5 rounded-xl border border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5 text-xs min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-slate-900 uppercase">{s.name}</span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200">
                      {SIGNER_ROLE_LABELS[s.role] || s.role}
                    </span>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                        s.status === 'assinado'
                          ? 'bg-emerald-100 text-emerald-800'
                          : 'bg-amber-100 text-amber-800'
                      }`}
                    >
                      {s.status === 'assinado' ? 'ASSINADO' : 'PENDENTE'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600">
                    CPF/CNPJ: <strong>{s.masked_cpf || maskCpfCnpj(s.cpf_confirmed || s.cpf_cnpj)}</strong>
                    {s.ip_address ? ` • IP: ${s.ip_address}` : ''}
                    {s.geolocation ? ` • GPS: ${s.geolocation}` : ''}
                    {s.signature_placement ? ` • Pág. ${s.signature_placement.page}` : ''}
                  </p>
                  {s.signed_at_br && (
                    <p className="text-[11px] text-emerald-700 font-semibold">
                      Assinado em: {s.signed_at_br}
                    </p>
                  )}
                  {s.signer_hash && (
                    <p className="text-[10px] font-mono text-slate-500 break-all">
                      Hash da assinatura: {s.signer_hash}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {s.selfie_image && (
                    <img
                      src={s.selfie_image}
                      alt={`Selfie de ${s.name}`}
                      className="h-14 w-14 rounded-lg object-cover border border-slate-300"
                    />
                  )}
                  {s.rubric_image && (
                    <div className="h-14 w-16 rounded-lg border border-slate-200 bg-slate-50 flex flex-col items-center justify-center p-1">
                      <img
                        src={s.rubric_image}
                        alt={`Rubrica de ${s.name}`}
                        className="max-h-9 max-w-full object-contain"
                      />
                      <span className="text-[7px] uppercase text-slate-400">Rubrica</span>
                    </div>
                  )}
                  {s.signature_image && (
                    <div className="h-14 w-36 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-center p-1.5">
                      <img
                        src={s.signature_image}
                        alt={`Assinatura de ${s.name}`}
                        className="max-h-11 max-w-full object-contain"
                      />
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Trilha de Auditoria Cronológica */}
        <div className="space-y-2">
          <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-700">
            Histórico Cronológico (Log Imutável)
          </h3>
          <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 text-[11px]">
            {auditTrail.map((ev) => (
              <div key={ev.id} className="p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <div>
                  <span className="font-bold text-slate-900">{ev.actor}</span>{' '}
                  <span className="text-slate-600">— {ev.details}</span>
                </div>
                <span className="font-mono text-[10px] text-slate-500 shrink-0">
                  {ev.at_br}
                  {ev.ip ? ` • IP ${ev.ip}` : ''}
                </span>
              </div>
            ))}
          </div>
        </div>

        {/* Cláusula de Validade Jurídica */}
        <p className="text-[10px] text-slate-500 leading-relaxed pt-3 border-t border-slate-200 text-justify">
          <strong>Validade Jurídica:</strong> Documento assinado eletronicamente nos termos do art. 10, § 2º, da Medida Provisória nº 2.200-2/2001, da Lei nº 14.063/2020 (art. 4º, inciso II — Assinatura Eletrônica Avançada) e do art. 784, § 4º, do Código de Processo Civil. A integridade do conteúdo é garantida pelo algoritmo criptográfico SHA-256 acima registrado e verificável publicamente através do código <strong>{verificationCode}</strong>.
        </p>
      </div>
    </div>
  );
}
