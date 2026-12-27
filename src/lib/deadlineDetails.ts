import { parseLocalDate } from '@/lib/businessDays';

export interface WitnessItem {
  id: string;
  name: string;
  phone: string;
  status: 'pendente' | 'confirmada' | 'intimada_455';
}

export interface PrepChecklistItem {
  id: string;
  label: string;
  done: boolean;
}

export interface DeadlineDossier {
  modality: 'telepresencial' | 'presencial';
  meetingLink: string;
  meetingId: string;
  meetingPassword: string;
  locationAddress: string;
  strategy: string;
  settlementMin: string;
  settlementMax: string;
  witnesses: WitnessItem[];
  checklist: PrepChecklistItem[];
  intimationText: string;
  originNote: string;
  clientWhatsapp: string;
}

const DOSSIER_PREFIX = '__TS_DOSSIER_V1__:';

export function buildDefaultChecklist(tipo: 'PRAZO' | 'AUDIENCIA'): PrepChecklistItem[] {
  if (tipo === 'AUDIENCIA') {
    return [
      { id: 'c-1', label: 'Cliente avisado e link/endereço enviado no WhatsApp', done: false },
      { id: 'c-2', label: 'Testemunhas confirmadas / intimação art. 455 protocolada', done: false },
      { id: 'c-3', label: 'Defesa / documentos conferidos nos autos (48h antes)', done: false },
      { id: 'c-4', label: 'Cálculo atualizado e faixa de acordo definidos', done: false },
      { id: 'c-5', label: 'Link, câmera e microfone testados (10 min antes)', done: false },
    ];
  }
  return [
    { id: 'c-1', label: 'Intimação lida na íntegra e prazo conferido (CPC)', done: false },
    { id: 'c-2', label: 'Documentos/provas do cliente conferidos', done: false },
    { id: 'c-3', label: 'Peça redigida e revisada', done: false },
    { id: 'c-4', label: 'Guia de custas/preparo verificada (se aplicável)', done: false },
    { id: 'c-5', label: 'Protocolo conferido e comprovante salvo', done: false },
  ];
}

export function createEmptyDossier(tipo: 'PRAZO' | 'AUDIENCIA'): DeadlineDossier {
  return {
    modality: tipo === 'AUDIENCIA' ? 'telepresencial' : 'presencial',
    meetingLink: '',
    meetingId: '',
    meetingPassword: '',
    locationAddress: '',
    strategy: '',
    settlementMin: '',
    settlementMax: '',
    witnesses: [],
    checklist: buildDefaultChecklist(tipo),
    intimationText: '',
    originNote: '',
    clientWhatsapp: '',
  };
}

export function parseDossier(
  observacoes: string | null | undefined,
  tipo: 'PRAZO' | 'AUDIENCIA' = 'PRAZO'
): DeadlineDossier {
  const base = createEmptyDossier(tipo);
  if (!observacoes) return base;

  if (observacoes.startsWith(DOSSIER_PREFIX)) {
    try {
      const parsed = JSON.parse(observacoes.slice(DOSSIER_PREFIX.length)) as Partial<DeadlineDossier>;
      return {
        ...base,
        ...parsed,
        witnesses: Array.isArray(parsed.witnesses) ? parsed.witnesses : [],
        checklist:
          Array.isArray(parsed.checklist) && parsed.checklist.length > 0
            ? parsed.checklist
            : base.checklist,
      };
    } catch {
      return { ...base, originNote: observacoes };
    }
  }

  return { ...base, originNote: observacoes };
}

export function serializeDossier(dossier: DeadlineDossier): string {
  return `${DOSSIER_PREFIX}${JSON.stringify(dossier)}`;
}

export function buildClientHearingWhatsAppMessage(params: {
  clientName: string;
  processNumber: string;
  title: string;
  dateIso: string;
  time?: string | null;
  dossier: DeadlineDossier;
}): string {
  const firstName = (params.clientName || 'Cliente').split(' ')[0];
  const dateStr = parseLocalDate(params.dateIso).toLocaleDateString('pt-BR');
  const timeStr = params.time ? ` às ${params.time}` : '';

  const lines: string[] = [
    `Olá, ${firstName}! Tudo bem?`,
    `Aqui é do escritório *Torres & Silva Advogados*.`,
    ``,
    `Passando para confirmar e enviar os dados da sua audiência:`,
    `📌 *Processo:* ${params.processNumber}`,
    `📅 *Data:* ${dateStr}${timeStr}`,
    `⚖️ *Ato:* ${params.title}`,
  ];

  if (params.dossier.modality === 'telepresencial' && params.dossier.meetingLink) {
    lines.push(``);
    lines.push(`💻 *Modalidade:* Telepresencial (Videoconferência)`);
    lines.push(`🔗 *Link da sala:* ${params.dossier.meetingLink}`);
    if (params.dossier.meetingId) lines.push(`🆔 *ID da reunião:* ${params.dossier.meetingId}`);
    if (params.dossier.meetingPassword) lines.push(`🔑 *Senha de acesso:* ${params.dossier.meetingPassword}`);
    lines.push(``);
    lines.push(`*Orientações importantes:*`);
    lines.push(`• Acesse o link com 10 minutos de antecedência;`);
    lines.push(`• Esteja com documento oficial com foto (RG ou CNH) em mãos;`);
    lines.push(`• Escolha um ambiente silencioso, iluminado e com boa internet, câmera e microfone funcionando.`);
  } else if (params.dossier.locationAddress) {
    lines.push(``);
    lines.push(`📍 *Local:* ${params.dossier.locationAddress}`);
    lines.push(`• Chegue com 20 minutos de antecedência levando documento oficial com foto.`);
  }

  lines.push(``);
  lines.push(`Por favor, confirme o recebimento desta mensagem. Qualquer dúvida, estamos à disposição!`);
  return lines.join('\n');
}

export function buildGoogleCalendarUrl(params: {
  title: string;
  processNumber: string;
  dateIso: string;
  time?: string | null;
  dossier: DeadlineDossier;
}): string {
  const dt = parseLocalDate(params.dateIso);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');

  let datesParam = `${y}${m}${d}/${y}${m}${d}`;
  if (params.time && /^\d{2}:\d{2}/.test(params.time)) {
    const [hh, mm] = params.time.split(':').map(Number);
    const startH = String(hh).padStart(2, '0');
    const startM = String(mm).padStart(2, '0');
    const endH = String(Math.min(23, hh + 1)).padStart(2, '0');
    datesParam = `${y}${m}${d}T${startH}${startM}00/${y}${m}${d}T${endH}${startM}00`;
  }

  const detailsParts = [`Processo: ${params.processNumber}`];
  if (params.dossier.meetingLink) detailsParts.push(`Link da sala: ${params.dossier.meetingLink}`);
  if (params.dossier.meetingId) detailsParts.push(`ID: ${params.dossier.meetingId}`);
  if (params.dossier.meetingPassword) detailsParts.push(`Senha: ${params.dossier.meetingPassword}`);
  if (params.dossier.strategy) detailsParts.push(`\nEstratégia:\n${params.dossier.strategy}`);

  const qs = new URLSearchParams({
    action: 'TEMPLATE',
    text: `[T&S] ${params.title}`,
    dates: datesParam,
    details: detailsParts.join('\n'),
    location: params.dossier.meetingLink || params.dossier.locationAddress || '',
  });
  return `https://calendar.google.com/calendar/render?${qs.toString()}`;
}
