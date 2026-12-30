'use client';

import { useState } from 'react';
import {
  X,
  Mail,
  MessageCircle,
  Send,
  Loader2,
  CheckCircle2,
  AlertTriangle,
  Copy,
  Check,
  ExternalLink,
} from 'lucide-react';
import { supabase } from '@/lib/supabaseClient';
import type { ClientNotificationLogItem } from '@/lib/deadlineDetails';

export interface ClientNotifyModalData {
  category: 'movimentacao' | 'audiencia' | 'acordo' | 'aviso_geral';
  clientName: string;
  clientEmail: string;
  clientWhatsapp: string;
  processNumber?: string;
  court?: string;
  eventDateBr?: string;
  eventTime?: string;
  meetingLink?: string;
  amountLabel?: string;
  beneficiary?: string;
  installmentLabel?: string;
  paymentInfo?: string;
  defaultSubject: string;
  defaultMessage: string;
  existingLogs?: ClientNotificationLogItem[];
}

interface ClientNotifyModalProps {
  data: ClientNotifyModalData;
  whatsappSignature?: string;
  onClose: () => void;
  onNotificationLogged?: (log: ClientNotificationLogItem) => Promise<void> | void;
}

function normalizeBrazilWhatsApp(rawPhone: string): string {
  const digits = (rawPhone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('55') && digits.length >= 12) return digits;
  if (digits.length === 10 || digits.length === 11) return `55${digits}`;
  return digits;
}

export default function ClientNotifyModal({
  data,
  whatsappSignature = 'Equipe Torres & Silva Advogados',
  onClose,
  onNotificationLogged,
}: ClientNotifyModalProps) {
  const [clientName, setClientName] = useState(data.clientName || '');
  const [email, setEmail] = useState(data.clientEmail || '');
  const [whatsapp, setWhatsapp] = useState(data.clientWhatsapp || '');
  const [subject, setSubject] = useState(data.defaultSubject || '');
  const [messageBody, setMessageBody] = useState(data.defaultMessage || '');
  const [copySender, setCopySender] = useState(true);

  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailResult, setEmailResult] = useState<{
    ok: boolean;
    text: string;
    needsSmtpSetup?: boolean;
  } | null>(null);
  const [copiedMsg, setCopiedMsg] = useState(false);
  const [logs, setLogs] = useState<ClientNotificationLogItem[]>(data.existingLogs || []);

  const categoryBadge =
    data.category === 'acordo'
      ? { label: 'Pagamento de Acordo', cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30' }
      : data.category === 'audiencia'
        ? { label: 'Lembrete de Audiência', cls: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30' }
        : data.category === 'movimentacao'
          ? { label: 'Movimentação / Publicação', cls: 'bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] border-[#b8975a]/35' }
          : { label: 'Aviso ao Cliente', cls: 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-300 dark:border-slate-700' };

  const buildWhatsAppFullText = () => {
    const greeting = `Olá, ${clientName ? clientName.split(' ')[0] : 'Cliente'}! Tudo bem?\nAqui é da *${whatsappSignature}*.\n\n`;
    const extraLines: string[] = [];
    if (data.meetingLink && !messageBody.includes(data.meetingLink)) {
      extraLines.push(`🔗 *Link da sala:* ${data.meetingLink}`);
    }
    const footer = `\n\nAtenciosamente,\n*${whatsappSignature}*`;
    return `${greeting}${messageBody.trim()}${extraLines.length ? `\n\n${extraLines.join('\n')}` : ''}${footer}`;
  };

  const handleSendEmail = async () => {
    if (!email.trim() || !email.includes('@')) {
      setEmailResult({
        ok: false,
        text: 'Informe um e-mail válido do cliente acima antes de enviar.',
      });
      return;
    }
    setSendingEmail(true);
    setEmailResult(null);
    try {
      const { data: sess } = await supabase.auth.getSession();
      const token = sess.session?.access_token;
      if (!token) {
        setEmailResult({
          ok: false,
          text: 'Sessão expirada. Recarregue a página e faça login novamente.',
        });
        return;
      }

      const res = await fetch('/api/notifications/send-client-email', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          to: email.trim(),
          copySender,
          subject: subject.trim(),
          category: data.category,
          clientName: clientName.trim() || 'Cliente',
          processNumber: data.processNumber,
          court: data.court,
          eventDateBr: data.eventDateBr,
          eventTime: data.eventTime,
          meetingLink: data.meetingLink,
          amountLabel: data.amountLabel,
          beneficiary: data.beneficiary,
          installmentLabel: data.installmentLabel,
          paymentInfo: data.paymentInfo,
          messageBody: messageBody.trim(),
        }),
      });

      const json = (await res.json()) as {
        success?: boolean;
        error?: string;
        needsSmtpSetup?: boolean;
        fromEmail?: string;
        sentAt?: string;
        sentBy?: string;
      };

      if (!res.ok || !json.success) {
        setEmailResult({
          ok: false,
          text: json.error || 'Não foi possível enviar o e-mail agora.',
          needsSmtpSetup: Boolean(json.needsSmtpSetup),
        });
        return;
      }

      const newLog: ClientNotificationLogItem = {
        id: `notif-email-${Date.now()}`,
        channel: 'email',
        recipient: email.trim(),
        subject: subject.trim(),
        sentAt: json.sentAt || new Date().toISOString(),
        sentBy: json.sentBy || 'Advogado',
        category: data.category,
      };
      setLogs((prev) => [newLog, ...prev]);
      await onNotificationLogged?.(newLog);

      setEmailResult({
        ok: true,
        text: `E-mail timbrado enviado com sucesso para ${email.trim()} via ${json.fromEmail || 'SMTP do escritório'}!`,
      });
    } catch (err: unknown) {
      setEmailResult({
        ok: false,
        text: err instanceof Error ? err.message : 'Erro de conexão ao disparar e-mail.',
      });
    } finally {
      setSendingEmail(false);
    }
  };

  const handleOpenWhatsApp = async () => {
    const normalized = normalizeBrazilWhatsApp(whatsapp);
    if (!normalized) {
      alert('Informe o número de WhatsApp do cliente (com DDD) para abrir a conversa.');
      return;
    }
    const text = buildWhatsAppFullText();
    const url = `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`;
    window.open(url, '_blank', 'noopener,noreferrer');

    const newLog: ClientNotificationLogItem = {
      id: `notif-wa-${Date.now()}`,
      channel: 'whatsapp',
      recipient: whatsapp.trim(),
      subject: subject.trim(),
      sentAt: new Date().toISOString(),
      sentBy: 'WhatsApp Web',
      category: data.category,
    };
    setLogs((prev) => [newLog, ...prev]);
    await onNotificationLogged?.(newLog);
  };

  const handleCopyText = () => {
    navigator.clipboard?.writeText(buildWhatsAppFullText()).catch(() => {});
    setCopiedMsg(true);
    setTimeout(() => setCopiedMsg(false), 1800);
  };

  return (
    <div className="fixed inset-0 bg-black/65 backdrop-blur-sm z-[60] flex items-center justify-center p-4">
      <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-2xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Cabeçalho */}
        <div className="bg-[#0f172a] text-white px-5 py-4 border-b border-[#b8975a]/40 flex items-center justify-between gap-3">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`text-[10px] font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full border ${categoryBadge.cls}`}
              >
                {categoryBadge.label}
              </span>
              {data.processNumber && (
                <span className="text-[11px] font-mono text-slate-300">{data.processNumber}</span>
              )}
            </div>
            <h3 className="text-base font-serif font-bold mt-1">
              Avisar Cliente — E-mail Timbrado &amp; WhatsApp
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-white/10 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Corpo */}
        <div className="p-5 overflow-y-auto space-y-4">
          {/* Resumo estruturado para Acordo / Audiência */}
          {(data.amountLabel || data.beneficiary || data.eventDateBr) && (
            <div className="rounded-xl bg-slate-50 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-3 flex flex-wrap gap-3 text-xs">
              {data.eventDateBr && (
                <div>
                  <span className="block text-[10px] font-bold uppercase text-slate-400">
                    {data.category === 'acordo' ? 'Vencimento' : 'Data'}
                  </span>
                  <strong className="text-slate-900 dark:text-white">
                    {data.eventDateBr}
                    {data.eventTime ? ` às ${data.eventTime}` : ''}
                  </strong>
                </div>
              )}
              {data.amountLabel && (
                <div>
                  <span className="block text-[10px] font-bold uppercase text-slate-400">Valor</span>
                  <strong className="text-emerald-700 dark:text-emerald-400">{data.amountLabel}</strong>
                </div>
              )}
              {data.beneficiary && (
                <div>
                  <span className="block text-[10px] font-bold uppercase text-slate-400">
                    Beneficiário(a)
                  </span>
                  <strong className="text-slate-900 dark:text-white">{data.beneficiary}</strong>
                </div>
              )}
              {data.installmentLabel && (
                <div>
                  <span className="block text-[10px] font-bold uppercase text-slate-400">Parcela</span>
                  <strong className="text-slate-900 dark:text-white">{data.installmentLabel}</strong>
                </div>
              )}
            </div>
          )}

          {/* Dados do Cliente */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                Nome do Cliente
              </label>
              <input
                type="text"
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Ex.: Q Tal Bar e Restaurante"
                className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                E-mail do Cliente
              </label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="cliente@empresa.com.br"
                className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
              />
            </div>
            <div>
              <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                WhatsApp (com DDD)
              </label>
              <input
                type="text"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                placeholder="(11) 99999-9999"
                className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
              />
            </div>
          </div>

          {/* Assunto e Mensagem */}
          <div>
            <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
              Assunto do E-mail
            </label>
            <input
              type="text"
              value={subject}
              onChange={(e) => setSubject(e.target.value)}
              className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[10px] font-bold uppercase text-slate-500">
                Mensagem ao Cliente (linguagem clara — enviada no E-mail e no WhatsApp)
              </label>
              <button
                type="button"
                onClick={handleCopyText}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-slate-500 hover:text-[#b8975a] cursor-pointer"
              >
                {copiedMsg ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-500" />
                    <span className="text-emerald-600 dark:text-emerald-400">Copiado!</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" />
                    <span>Copiar texto</span>
                  </>
                )}
              </button>
            </div>
            <textarea
              rows={7}
              value={messageBody}
              onChange={(e) => setMessageBody(e.target.value)}
              className="w-full px-3 py-2.5 text-xs leading-relaxed rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-900 dark:text-white outline-none focus:border-[#b8975a]"
            />
          </div>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300 cursor-pointer">
            <input
              type="checkbox"
              checked={copySender}
              onChange={(e) => setCopySender(e.target.checked)}
              className="accent-[#b8975a]"
            />
            <span>Enviar cópia (CC) para o meu e-mail no Outlook para registro</span>
          </label>

          {emailResult && (
            <div
              className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                emailResult.ok
                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200'
                  : 'bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
              }`}
            >
              {emailResult.ok ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
              ) : (
                <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0 mt-0.5" />
              )}
              <div className="space-y-1">
                <p>{emailResult.text}</p>
                {emailResult.needsSmtpSetup && (
                  <a
                    href="/dashboard/advogado/configuracoes?tab=conectores"
                    className="inline-flex items-center gap-1 underline font-bold"
                  >
                    Abrir Configurações → Conectores (SMTP UOL Host)
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>
          )}

          {/* Histórico de Envios */}
          {logs.length > 0 && (
            <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
              <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                Histórico de Avisos Enviados ({logs.length})
              </p>
              <div className="space-y-1 max-h-28 overflow-y-auto">
                {logs.map((l) => (
                  <div
                    key={l.id}
                    className="text-[11px] flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800"
                  >
                    <span className="flex items-center gap-1.5 text-slate-700 dark:text-slate-200 truncate">
                      {l.channel === 'email' ? (
                        <Mail className="h-3.5 w-3.5 text-[#b8975a] shrink-0" />
                      ) : (
                        <MessageCircle className="h-3.5 w-3.5 text-emerald-500 shrink-0" />
                      )}
                      <strong className="uppercase text-[10px]">{l.channel}</strong>
                      <span className="truncate">{l.recipient}</span>
                    </span>
                    <span className="text-[10px] text-slate-400 shrink-0">
                      {new Date(l.sentAt).toLocaleString('pt-BR', {
                        day: '2-digit',
                        month: '2-digit',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Rodapé de Ações */}
        <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-900/70 border-t border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-600 dark:text-slate-300 hover:bg-slate-200/60 dark:hover:bg-slate-800 cursor-pointer"
          >
            Fechar
          </button>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleOpenWhatsApp()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold shadow-sm cursor-pointer transition-colors"
            >
              <MessageCircle className="h-4 w-4" />
              <span>Avisar no WhatsApp</span>
            </button>

            <button
              type="button"
              disabled={sendingEmail}
              onClick={() => void handleSendEmail()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/50 text-xs font-bold shadow-sm cursor-pointer disabled:opacity-60 transition-colors"
            >
              {sendingEmail ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              <span>{sendingEmail ? 'Enviando E-mail...' : 'Enviar E-mail Timbrado'}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
