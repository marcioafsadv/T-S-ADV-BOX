'use client';

import { useState, useEffect, useCallback, use } from 'react';
import Link from 'next/link';
import {
  ShieldCheck,
  CheckCircle2,
  AlertTriangle,
  Camera,
  MapPin,
  Printer,
  Lock,
  FileText,
  ExternalLink,
  Loader2,
  MousePointerClick,
} from 'lucide-react';
import SignaturePad, { type SignaturePadValue } from '@/components/assinador/SignaturePad';
import PaginatedDocumentView from '@/components/assinador/PaginatedDocumentView';
import SignedCertificateView from '@/components/assinador/SignedCertificateView';
import {
  DOC_TYPE_LABELS,
  SIGNER_ROLE_LABELS,
  compressSelfieImage,
  splitDocumentTextIntoPages,
  type PublicSigningPayload,
  type SignaturePlacement,
} from '@/lib/signatureTypes';

export default function PublicSigningPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = use(params);

  const [payload, setPayload] = useState<PublicSigningPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState('');

  // Campos de assinatura
  const [cpfConfirmed, setCpfConfirmed] = useState('');
  const [sigMode, setSigMode] = useState<'draw' | 'type' | 'upload'>('draw');
  const [sigImage, setSigImage] = useState('');
  const [sigTypedName, setSigTypedName] = useState('');
  const [rubricImage, setRubricImage] = useState('');
  const [rubricOnOtherPages, setRubricOnOtherPages] = useState(true);
  const [placement, setPlacement] = useState<SignaturePlacement>({
    page: 1,
    xPct: 50,
    yPct: 78,
    widthPct: 28,
  });

  const [selfieImage, setSelfieImage] = useState('');
  const [geoText, setGeoText] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState('');
  const [showCertificate, setShowCertificate] = useState(false);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setErrorMsg('');
      try {
        const res = await fetch(`/api/assinador/public/${encodeURIComponent(token)}`);
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.error || 'Link de assinatura inválido.');
        }
        const typed = data as PublicSigningPayload;
        setPayload(typed);
        setCpfConfirmed(typed.currentSigner.cpf_cnpj || '');
        setSigTypedName(typed.currentSigner.name || '');

        // Posição inicial inteligente: última página; esquerda para Contratante/Outorgante, direita para Advogado/Contratada!
        const totalPages = typed.envelope.document_text
          ? splitDocumentTextIntoPages(typed.envelope.document_text).length
          : 1;
        const isOfficeRole = typed.currentSigner.role === 'advogado';
        const hasTwoSigners = typed.allSigners.length >= 2;
        setPlacement({
          page: totalPages,
          xPct: hasTwoSigners ? (isOfficeRole ? 72 : 28) : 50,
          yPct: 76,
          widthPct: 26,
        });
      } catch (err: unknown) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    };
    load();
  }, [token]);

  const handleSignaturePadChange = useCallback((data: SignaturePadValue) => {
    setSigMode(data.mode);
    setSigImage(data.dataUrl);
    setSigTypedName(data.typedName);
    setRubricImage(data.rubricDataUrl);
    setRubricOnOtherPages(data.rubricOnOtherPages);
  }, []);

  const handleSelfieUpload = async (file: File | null) => {
    if (!file) return;
    try {
      const compressed = await compressSelfieImage(file);
      setSelfieImage(compressed);
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Erro ao processar selfie.');
    }
  };

  const handleCaptureGeo = () => {
    if (!navigator.geolocation) {
      alert('Seu navegador não suporta geolocalização.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGeoText(`${pos.coords.latitude.toFixed(5)}, ${pos.coords.longitude.toFixed(5)}`);
      },
      () => {
        alert('Permissão de localização não concedida. Ela é opcional.');
      },
      { timeout: 8000 }
    );
  };

  const handleSignSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payload || submitting) return;
    setSubmitError('');

    if (!sigImage) {
      setSubmitError('Desenhe, suba ou digite sua assinatura antes de finalizar.');
      return;
    }
    if (!acceptedTerms) {
      setSubmitError('Marque a caixa declarando que leu e concorda em assinar eletronicamente.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/assinador/public/${encodeURIComponent(token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cpf_confirmed: cpfConfirmed,
          signature_mode: sigMode,
          signature_image: sigImage,
          signature_typed_name: sigTypedName,
          rubric_image: rubricImage || undefined,
          rubric_on_other_pages: rubricOnOtherPages,
          signature_placement: payload.envelope.document_text ? placement : undefined,
          selfie_image: selfieImage || undefined,
          geolocation: geoText || undefined,
          accepted_mp_terms: acceptedTerms,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Falha ao concluir assinatura.');
      }
      setPayload(data as PublicSigningPayload);
    } catch (err: unknown) {
      setSubmitError(err instanceof Error ? err.message : String(err));
    } finally {
      setSubmitting(false);
    }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const verifyUrl = payload ? `${origin}/verificar/${payload.envelope.verification_code}` : '';

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center p-6 text-slate-600 gap-3">
        <Loader2 className="h-8 w-8 animate-spin text-[#b8975a]" />
        <p className="text-sm font-medium">Carregando documento seguro para assinatura...</p>
      </div>
    );
  }

  if (errorMsg || !payload) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-white rounded-2xl border border-slate-200 shadow-lg p-6 text-center space-y-3">
          <AlertTriangle className="h-10 w-10 text-amber-500 mx-auto" />
          <h1 className="text-lg font-serif font-bold text-slate-900">Link Indisponível</h1>
          <p className="text-sm text-slate-500">{errorMsg || 'Documento não localizado.'}</p>
        </div>
      </div>
    );
  }

  const { envelope, currentSigner, allSigners } = payload;
  const officeName = envelope.office_snapshot?.office_name || 'Torres & Silva Advogados Associados';
  const alreadySigned = currentSigner.status === 'assinado';
  const isCancelled = envelope.status === 'cancelado';

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900 pb-16">
      {/* Topbar Segura White-Label */}
      <header className="no-print bg-[#111111] text-white border-b border-[#b8975a]/30 sticky top-0 z-30">
        <div className="max-w-4xl mx-auto px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src={envelope.office_snapshot?.logo_url || '/logo-torres-silva.jpg'}
              alt={officeName}
              className="h-9 w-auto rounded-lg border border-[#b8975a]/30 object-contain bg-black"
            />
            <div className="min-w-0">
              <span className="block text-xs font-serif font-bold text-[#e2c690] truncate">
                {officeName}
              </span>
              <span className="flex items-center gap-1 text-[10px] text-slate-400">
                <Lock className="h-3 w-3 text-emerald-400" />
                <span>Assinatura Eletrônica Jurídica • MP 2.200-2/2001</span>
              </span>
            </div>
          </div>

          <span className="text-[10px] font-mono px-2.5 py-1 rounded-full bg-white/10 text-[#e2c690] border border-[#b8975a]/30 shrink-0">
            {envelope.verification_code}
          </span>
        </div>
      </header>

      <main className="max-w-4xl mx-auto px-4 py-6 space-y-6">
        {/* Banner de Status quando já assinado ou cancelado */}
        {isCancelled ? (
          <div className="no-print p-5 rounded-2xl bg-red-50 border border-red-200 text-red-900 flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-red-600 shrink-0 mt-0.5" />
            <div>
              <h2 className="text-sm font-bold">Documento Cancelado</h2>
              <p className="text-xs mt-0.5">
                Este envelope foi cancelado pelo escritório e não aceita mais assinaturas.
              </p>
            </div>
          </div>
        ) : alreadySigned ? (
          <div className="no-print p-5 rounded-2xl bg-emerald-50 border border-emerald-200 space-y-4 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="h-7 w-7 text-emerald-600 shrink-0" />
                <div>
                  <h2 className="text-base font-serif font-bold text-emerald-950">
                    Assinatura Registrada com Sucesso!
                  </h2>
                  <p className="text-xs text-emerald-800 mt-0.5">
                    Obrigado, <strong>{currentSigner.name}</strong>. Sua assinatura foi posicionada e selada com criptografia SHA-256 em{' '}
                    <strong>{currentSigner.signed_at_br}</strong>.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => {
                    setShowCertificate(true);
                    setTimeout(() => window.print(), 200);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs cursor-pointer"
                >
                  <Printer className="h-3.5 w-3.5" />
                  <span>Baixar / Imprimir PDF Assinado</span>
                </button>
                <Link
                  href={`/verificar/${envelope.verification_code}`}
                  target="_blank"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white border border-emerald-300 text-emerald-800 text-xs font-bold hover:bg-emerald-100/50"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  <span>Verificar Autenticidade</span>
                </Link>
              </div>
            </div>

            <div className="p-3 rounded-xl bg-white/80 border border-emerald-200/80 text-[11px] font-mono text-emerald-950 break-all">
              <span className="font-sans font-bold text-[10px] uppercase text-emerald-700 block mb-0.5">
                Hash SHA-256 da sua assinatura:
              </span>
              {currentSigner.signer_hash}
            </div>
          </div>
        ) : (
          <div className="no-print p-4 rounded-2xl bg-white border border-slate-200 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <div>
              <span className="text-[10px] font-extrabold uppercase tracking-wider text-[#8c6b39]">
                {DOC_TYPE_LABELS[envelope.doc_type] || envelope.doc_type}
              </span>
              <h1 className="text-lg font-serif font-bold text-slate-900">{envelope.title}</h1>
              <p className="text-xs text-slate-500">
                Signatário: <strong>{currentSigner.name}</strong> ({SIGNER_ROLE_LABELS[currentSigner.role]})
              </p>
            </div>
            <a
              href="#painel-assinatura"
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold shrink-0"
            >
              <MousePointerClick className="h-3.5 w-3.5" />
              <span>Ir para Assinatura</span>
            </a>
          </div>
        )}

        {/* Visualização Completa do Documento / Certificado */}
        {alreadySigned || showCertificate ? (
          <SignedCertificateView
            verificationCode={envelope.verification_code}
            title={envelope.title}
            docType={envelope.doc_type}
            status={envelope.status}
            documentText={envelope.document_text}
            pdfDataUrl={envelope.pdf_data_url}
            pdfFilename={envelope.pdf_filename}
            documentHash={envelope.document_hash}
            finalHash={envelope.final_hash}
            office={envelope.office_snapshot}
            signers={allSigners}
            auditTrail={envelope.audit_trail}
            verifyUrl={verifyUrl}
          />
        ) : (
          <>
            {/* PASSO 1: CONFIGURAR / SUBIR / DESENHAR ASSINATURA E RUBRICA */}
            {!isCancelled && (
              <div
                id="painel-assinatura"
                className="bg-white rounded-2xl border-2 border-[#b8975a]/50 shadow-md p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-center gap-2.5 pb-3 border-b border-slate-100">
                  <div className="h-9 w-9 rounded-xl bg-[#111111] text-[#e2c690] flex items-center justify-center shrink-0">
                    <ShieldCheck className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-serif font-bold text-slate-900">
                      1. Prepare sua Assinatura &amp; Rubrica
                    </h2>
                    <p className="text-xs text-slate-500">
                      Desenhe, suba sua assinatura gravada ou use a tipográfica. Em seguida, clique/arraste diretamente no contrato abaixo para posicionar onde desejar!
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                      Signatário
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={currentSigner.name}
                      className="w-full px-3 py-2 text-sm font-semibold rounded-lg bg-slate-100 border border-slate-200 text-slate-700"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                      Confirme seu CPF ou CNPJ *
                    </label>
                    <input
                      type="text"
                      required
                      value={cpfConfirmed}
                      onChange={(e) => setCpfConfirmed(e.target.value)}
                      placeholder="000.000.000-00"
                      className="w-full px-3 py-2 text-sm font-mono font-semibold rounded-lg bg-slate-50 border border-slate-300 outline-none focus:border-[#b8975a]"
                    />
                  </div>
                </div>

                <SignaturePad
                  defaultName={currentSigner.name}
                  onChange={handleSignaturePadChange}
                />
              </div>
            )}

            {/* PASSO 2: LEITURA & POSICIONAMENTO INTERATIVO NO DOCUMENTO (FOLHAS A4) */}
            {envelope.document_text ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between px-1">
                  <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-600">
                    2. Leia o Documento e Posicione sua Assinatura (Clique ou Arraste)
                  </h2>
                  {sigImage && (
                    <span className="text-[11px] font-semibold text-emerald-700">
                      ✓ Assinatura visível na Página {placement.page}
                    </span>
                  )}
                </div>

                <PaginatedDocumentView
                  documentText={envelope.document_text}
                  office={envelope.office_snapshot}
                  existingSigners={allSigners}
                  interactive={!isCancelled}
                  activeSignerName={currentSigner.name}
                  activeSignatureImage={sigImage}
                  activeRubricImage={rubricImage}
                  activeRubricOnOtherPages={rubricOnOtherPages}
                  activePlacement={placement}
                  onPlacementChange={setPlacement}
                />
              </div>
            ) : envelope.pdf_data_url ? (
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-800">
                    <FileText className="h-4 w-4 text-[#b8975a]" />
                    <span>{envelope.pdf_filename || envelope.title}</span>
                  </span>
                  <a
                    href={envelope.pdf_data_url}
                    download={envelope.pdf_filename || `${envelope.verification_code}.pdf`}
                    className="inline-flex items-center gap-1 text-xs font-bold text-blue-600 hover:underline"
                  >
                    <span>Baixar PDF para ler</span>
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
                <iframe
                  src={envelope.pdf_data_url}
                  title={envelope.title}
                  className="w-full h-[520px] rounded-xl border border-slate-200"
                />
              </div>
            ) : null}

            {/* PASSO 3: CONFIRMAÇÃO FINAL, SELFIE/GPS E ACEITE LEGAL */}
            {!isCancelled && (
              <form
                onSubmit={handleSignSubmit}
                className="bg-white rounded-2xl border-2 border-emerald-500/40 shadow-lg p-5 sm:p-6 space-y-4"
              >
                <h2 className="text-base font-serif font-bold text-slate-900">
                  3. Confirmar &amp; Finalizar Assinatura Eletrônica
                </h2>

                {/* Selfie (opcional ou obrigatória) + GPS opcional */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                        <Camera className="h-3.5 w-3.5 text-[#8c6b39]" />
                        <span>
                          Selfie de validação {currentSigner.require_selfie ? '(Obrigatória)' : '(Opcional)'}
                        </span>
                      </span>
                      {selfieImage && (
                        <span className="text-[10px] font-bold text-emerald-600">✓ Anexada</span>
                      )}
                    </div>
                    <div className="flex items-center gap-2.5">
                      {selfieImage && (
                        <img
                          src={selfieImage}
                          alt="Selfie"
                          className="h-11 w-11 rounded-lg object-cover border border-slate-300"
                        />
                      )}
                      <label className="flex-1 text-center py-2 px-3 rounded-lg bg-white border border-slate-300 hover:border-[#b8975a] text-xs font-semibold text-slate-700 cursor-pointer">
                        {selfieImage ? 'Trocar Selfie' : 'Tirar / Enviar Selfie'}
                        <input
                          type="file"
                          accept="image/*"
                          capture="user"
                          className="hidden"
                          onChange={(e) => {
                            handleSelfieUpload(e.target.files?.[0] || null);
                            e.target.value = '';
                          }}
                        />
                      </label>
                    </div>
                  </div>

                  <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200 space-y-2 flex flex-col justify-between">
                    <span className="text-[11px] font-bold text-slate-700 flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 text-[#8c6b39]" />
                      <span>Geolocalização (Opcional — reforça auditoria)</span>
                    </span>
                    <button
                      type="button"
                      onClick={handleCaptureGeo}
                      className="w-full py-2 px-3 rounded-lg bg-white border border-slate-300 hover:border-[#b8975a] text-xs font-semibold text-slate-700 cursor-pointer"
                    >
                      {geoText ? `✓ Localização anexada (${geoText})` : 'Anexar minha localização atual'}
                    </button>
                  </div>
                </div>

                {/* Aceite Legal MP 2.200-2/2001 */}
                <label className="flex items-start gap-2.5 p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptedTerms}
                    onChange={(e) => setAcceptedTerms(e.target.checked)}
                    className="mt-0.5 h-4 w-4 accent-[#b8975a] shrink-0"
                  />
                  <span className="text-xs text-slate-700 leading-relaxed">
                    <strong>Declaro que li integralmente o documento acima</strong>, conferi o posicionamento da minha assinatura e concordo em assiná-lo eletronicamente, reconhecendo sua plena validade jurídica nos termos do art. 10, § 2º, da <strong>Medida Provisória nº 2.200-2/2001</strong> e da <strong>Lei nº 14.063/2020</strong>.
                  </span>
                </label>

                {submitError && (
                  <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-xs font-semibold text-red-700">
                    {submitError}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm shadow-lg transition-all cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
                >
                  {submitting ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      <span>Selando assinatura, rubricas e gerando hash SHA-256...</span>
                    </>
                  ) : (
                    <>
                      <ShieldCheck className="h-5 w-5" />
                      <span>Finalizar e Assinar Documento</span>
                    </>
                  )}
                </button>
              </form>
            )}
          </>
        )}
      </main>
    </div>
  );
}
