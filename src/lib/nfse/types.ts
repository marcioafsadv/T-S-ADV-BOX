export type NfseEnvironment = 'homologacao' | 'producao';

export interface NfseStoredConfig {
  enabled: boolean;
  environment: NfseEnvironment;
  prestadorCnpj: string;
  prestadorRazaoSocial: string;
  prestadorIm: string;
  prestadorMunicipioIbge: string;
  prestadorMunicipioNome: string;
  prestadorUf: string;
  prestadorEndereco: string;
  prestadorCep: string;
  prestadorTelefone: string;
  prestadorEmail: string;
  opSimpNac: 1 | 2 | 3; // 1=Não Optante, 2=MEI, 3=ME/EPP Simples Nacional
  regApTribSN: 1 | 2 | 3; // 1=Tributos federais e municipal pelo SN
  regEspTrib: 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0=Nenhum
  cTribNac: string; // 6 dígitos: 171401 (17.14.01 - Advocacia)
  cTribMun: string; // 3 dígitos: 001
  cNbs: string; // 9 dígitos: 113019000 (1.1301.90.00)
  pTotTribSN: number; // Alíquota aproximada Simples Nacional (ex.: 4.50)
  dpsSerie: string; // Faixa API própria (ex.: 00001 — sem conflito com 70000 web)
  nextDpsNumber: number;
  certUploaded: boolean;
  certFileName?: string;
  certSubjectCn?: string;
  certCnpj?: string;
  certIssuer?: string;
  certValidFrom?: string;
  certValidTo?: string;
  certPassword?: string;
  lastTestedAt?: string;
  lastTestOk?: boolean;
  lastTestMessage?: string;
}

export const DEFAULT_NFSE_CONFIG: NfseStoredConfig = {
  enabled: false,
  environment: 'homologacao',
  prestadorCnpj: '55698582000113',
  prestadorRazaoSocial: 'Torres & Silva Advogados Associados',
  prestadorIm: '',
  prestadorMunicipioIbge: '3523909',
  prestadorMunicipioNome: 'Itu',
  prestadorUf: 'SP',
  prestadorEndereco: 'R CARLOS SCALET, 58, PARQUE RESIDENCIAL PRESIDENTE MEDICI',
  prestadorCep: '13310131',
  prestadorTelefone: '11955996164',
  prestadorEmail: 'contato@torresesilvaadvocacia.com.br',
  opSimpNac: 3,
  regApTribSN: 1,
  regEspTrib: 0,
  cTribNac: '171401',
  cTribMun: '001',
  cNbs: '113019000',
  pTotTribSN: 4.5,
  dpsSerie: '00001',
  nextDpsNumber: 1,
  certUploaded: false,
};

export interface NfseTomadorInput {
  name: string;
  cpfCnpj: string;
  email?: string;
  phone?: string;
  cep?: string;
  street?: string;
  number?: string;
  neighborhood?: string;
  cityIbge?: string;
  cityName?: string;
  uf?: string;
}

export interface NfseEmitRequestInput {
  entryId?: string;
  clientFolderId?: string;
  lawsuitNumber?: string;
  competenceDate: string; // YYYY-MM-DD
  serviceAmount: number;
  description: string;
  tomador: NfseTomadorInput;
  cTribNac?: string;
  cTribMun?: string;
  cNbs?: string;
  pTotTribSN?: number;
  saveToDrive?: boolean;
  sendEmailToClient?: boolean;
}

export interface IssuedNfseRecord {
  environment: NfseEnvironment;
  chaveAcesso: string;
  numeroNfse: string;
  numeroDps: number;
  serieDps: string;
  idDps: string;
  issuedAt: string;
  competenceDate: string;
  amount: number;
  tomadorName: string;
  tomadorCpfCnpj: string;
  tomadorEmail?: string;
  tomadorCity?: string;
  tomadorUf?: string;
  tomadorAddress?: string;
  tomadorCep?: string;
  description: string;
  cTribNac: string;
  cTribMun: string;
  cNbs: string;
  pTotTribSN: number;
  prestadorCnpj: string;
  prestadorRazaoSocial: string;
  prestadorMunicipio: string;
  prestadorUf: string;
  prestadorEndereco: string;
  prestadorCep: string;
  prestadorEmail: string;
  prestadorTelefone: string;
  status: 'autorizada' | 'cancelada';
  drivePdfUrl?: string;
  driveXmlUrl?: string;
  driveFolderUrl?: string;
  emailedTo?: string;
  xmlStored?: boolean;
}

const NFSE_MARKER_START = '[NFSE_DATA]';
const NFSE_MARKER_END = '[/NFSE_DATA]';

export function onlyDigits(raw?: string | null): string {
  return String(raw || '').replace(/\D/g, '');
}

export function formatCpfCnpjDisplay(raw?: string | null): string {
  const d = onlyDigits(raw);
  if (d.length === 14) {
    return `${d.slice(0, 2)}.${d.slice(2, 5)}.${d.slice(5, 8)}/${d.slice(8, 12)}-${d.slice(12)}`;
  }
  if (d.length === 11) {
    return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
  }
  return String(raw || '').trim();
}

export function formatCepDisplay(raw?: string | null): string {
  const d = onlyDigits(raw);
  if (d.length === 8) return `${d.slice(0, 2)}.${d.slice(2, 5)}-${d.slice(5)}`;
  return String(raw || '').trim();
}

export function formatCtribNacDisplay(raw?: string | null): string {
  const d = onlyDigits(raw).padEnd(6, '0').slice(0, 6);
  return `${d.slice(0, 2)}.${d.slice(2, 4)}.${d.slice(4, 6)}`;
}

export function formatNbsDisplay(raw?: string | null): string {
  const d = onlyDigits(raw);
  if (d.length === 9) {
    return `${d.slice(0, 1)}.${d.slice(1, 5)}.${d.slice(5, 7)}.${d.slice(7, 9)}`;
  }
  return String(raw || '').trim();
}

/**
 * Extrai metadados de NFS-e persistidos no campo `notes` do lançamento financeiro,
 * mantendo as anotações humanas do advogado intactas.
 */
export function parseEntryNfse(notes?: string | null): {
  cleanNotes: string;
  nfse: IssuedNfseRecord | null;
} {
  const raw = String(notes || '');
  const startIdx = raw.indexOf(NFSE_MARKER_START);
  const endIdx = raw.indexOf(NFSE_MARKER_END);
  if (startIdx < 0 || endIdx < 0 || endIdx <= startIdx) {
    return { cleanNotes: raw, nfse: null };
  }

  const jsonStr = raw.slice(startIdx + NFSE_MARKER_START.length, endIdx).trim();
  const cleanNotes = `${raw.slice(0, startIdx)}${raw.slice(endIdx + NFSE_MARKER_END.length)}`.trim();

  try {
    const parsed = JSON.parse(jsonStr) as IssuedNfseRecord;
    if (parsed && typeof parsed.chaveAcesso === 'string' && parsed.chaveAcesso.length > 0) {
      return { cleanNotes, nfse: parsed };
    }
  } catch {
    // marcador corrompido — ignora
  }
  return { cleanNotes, nfse: null };
}

export function attachEntryNfse(
  notes: string | null | undefined,
  nfse: IssuedNfseRecord
): string {
  const { cleanNotes } = parseEntryNfse(notes);
  const serialized = `${NFSE_MARKER_START}${JSON.stringify(nfse)}${NFSE_MARKER_END}`;
  return cleanNotes ? `${cleanNotes}\n\n${serialized}` : serialized;
}

export function parseFreeformAddress(rawAddress?: string | null): {
  street: string;
  number: string;
  neighborhood: string;
  cityName: string;
  uf: string;
  cep: string;
} {
  const raw = String(rawAddress || '').trim();
  if (!raw) {
    return { street: '', number: '', neighborhood: '', cityName: '', uf: '', cep: '' };
  }

  const cepMatch = raw.match(/\b(\d{2}\.?\d{3}-?\d{3})\b/);
  const cep = cepMatch ? onlyDigits(cepMatch[1]) : '';

  const ufMatch = raw.match(/[-/,]\s*([A-Z]{2})\b/);
  const uf = ufMatch ? ufMatch[1] : '';

  const cleaned = raw
    .replace(/CEP\s*:?\s*\d{2}\.?\d{3}-?\d{3}/i, '')
    .replace(/\b\d{2}\.?\d{3}-?\d{3}\b/, '')
    .trim();

  const parts = cleaned
    .split(',')
    .map((p) => p.trim())
    .filter(Boolean);

  const street = parts[0] || '';
  const numMatch = (parts[1] || '').match(/^(?:n[º°o.]?\s*)?(\d+[A-Za-z]?|S\/N)/i);
  const number = numMatch ? numMatch[1] : '';
  const neighborhood = parts[2] || '';

  let cityName = '';
  const cityUfMatch = cleaned.match(/([A-Za-zÀ-ÿ\s]{2,40})\s*[-/]\s*([A-Z]{2})\b/);
  if (cityUfMatch) {
    cityName = cityUfMatch[1].split(',').pop()?.trim() || '';
  }

  return { street, number, neighborhood, cityName, uf, cep };
}
