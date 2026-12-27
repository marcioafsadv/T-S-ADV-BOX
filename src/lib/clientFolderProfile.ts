import type { ClientFolder, ClienteCadastrado } from '@/lib/types';

export interface ClientFolderProfile {
  clientType: 'individual' | 'corporate';
  fullName: string;
  rg: string;
  cpfCnpj: string;
  nationality: string;
  maritalStatus: string;
  profession: string;
  email: string;
  phone: string;
  address: string;
  opposingParty: string;
  avatarUrl: string;
  // Campos específicos de Pessoa Jurídica
  legalRepName: string;
  legalRepRole: string;
  legalRepCpf: string;
  legalRepRg: string;
  stateRegistration: string;
  linkedClientId?: string;
  freeNotes: string;
}

const PROFILE_MARKER = '<!--TS_CLIENT_PROFILE_V1-->';

export function detectIsCorporate(name: string, cpfCnpj?: string, explicitType?: string): boolean {
  if (explicitType === 'corporate') return true;
  const digits = String(cpfCnpj || '').replace(/\D/g, '');
  if (digits.length === 14) return true;
  if (
    /\b(ltda|s\/a|s\.a\.|eireli|mei|epp|sociedade|associa[çc][ãa]o|instituto|banco|companhia|cia|empresa|com[ée]rcio|ind[úu]stria|servi[çc]os|restaurante|bar|condom[íi]nio)\b|&/i.test(
      name || ''
    )
  ) {
    return true;
  }
  return false;
}

export function createEmptyProfile(folder?: Partial<ClientFolder>): ClientFolderProfile {
  const isCorp = detectIsCorporate(folder?.client_name || '');
  return {
    clientType: isCorp ? 'corporate' : 'individual',
    fullName: folder?.client_name || '',
    rg: '',
    cpfCnpj: '',
    nationality: 'brasileiro(a)',
    maritalStatus: 'casado(a)',
    profession: '',
    email: '',
    phone: folder?.client_whatsapp || '',
    address: '',
    opposingParty: '',
    avatarUrl: '',
    legalRepName: '',
    legalRepRole: 'sócio(a) administrador(a)',
    legalRepCpf: '',
    legalRepRg: '',
    stateRegistration: '',
    linkedClientId: '',
    freeNotes: '',
  };
}

export function parseFolderProfile(
  folder: ClientFolder,
  fallbackClient?: ClienteCadastrado | null
): ClientFolderProfile {
  const base = createEmptyProfile(folder);

  if (fallbackClient) {
    base.linkedClientId = fallbackClient.id;
    base.cpfCnpj =
      fallbackClient.cpf_cnpj && !fallbackClient.cpf_cnpj.startsWith('PEND-')
        ? fallbackClient.cpf_cnpj
        : '';
    base.email =
      fallbackClient.client_email && !fallbackClient.client_email.endsWith('.local')
        ? fallbackClient.client_email
        : '';
    base.phone =
      base.phone || (fallbackClient.client_phone !== 'Pendente' ? fallbackClient.client_phone : '');
    base.address = fallbackClient.address || '';
    if (detectIsCorporate(folder.client_name, base.cpfCnpj, fallbackClient.client_type)) {
      base.clientType = 'corporate';
    }
  }

  const rawNotes = folder.notes || '';
  const idx = rawNotes.indexOf(PROFILE_MARKER);
  if (idx >= 0) {
    try {
      const jsonPart = rawNotes.slice(idx + PROFILE_MARKER.length).trim();
      const parsed = JSON.parse(jsonPart) as Partial<ClientFolderProfile>;
      const resolvedCpf = parsed.cpfCnpj ?? base.cpfCnpj;
      const resolvedType: 'individual' | 'corporate' =
        parsed.clientType === 'corporate' || parsed.clientType === 'individual'
          ? parsed.clientType
          : detectIsCorporate(folder.client_name, resolvedCpf, fallbackClient?.client_type)
            ? 'corporate'
            : 'individual';

      return {
        ...base,
        ...parsed,
        clientType: resolvedType,
        fullName: folder.client_name || parsed.fullName || base.fullName,
        phone: folder.client_whatsapp || parsed.phone || base.phone,
        freeNotes: rawNotes.slice(0, idx).trim() || parsed.freeNotes || '',
      };
    } catch {
      return { ...base, freeNotes: rawNotes };
    }
  }

  return { ...base, freeNotes: rawNotes };
}

export function serializeFolderProfile(profile: ClientFolderProfile): string {
  const cleanJson = JSON.stringify({
    clientType: profile.clientType || 'individual',
    rg: profile.rg || '',
    cpfCnpj: profile.cpfCnpj || '',
    nationality: profile.nationality || 'brasileiro(a)',
    maritalStatus: profile.maritalStatus || 'casado(a)',
    profession: profile.profession || '',
    email: profile.email || '',
    phone: profile.phone || '',
    address: profile.address || '',
    opposingParty: profile.opposingParty || '',
    avatarUrl: profile.avatarUrl || '',
    legalRepName: profile.legalRepName || '',
    legalRepRole: profile.legalRepRole || 'sócio(a) administrador(a)',
    legalRepCpf: profile.legalRepCpf || '',
    legalRepRg: profile.legalRepRg || '',
    stateRegistration: profile.stateRegistration || '',
    linkedClientId: profile.linkedClientId || '',
  });
  const prefix = profile.freeNotes?.trim() ? `${profile.freeNotes.trim()}\n` : '';
  return `${prefix}${PROFILE_MARKER}${cleanJson}`;
}

export function mapCaseTypeToLegalArea(caseType: string): string {
  const lower = (caseType || '').toLowerCase();
  if (lower.includes('trabalh')) return 'Trabalhista';
  if (lower.includes('previd') || lower.includes('inss')) return 'Previdenciário';
  if (lower.includes('voo') || lower.includes('aér') || lower.includes('aer')) return 'Aéreo';
  if (lower.includes('consum')) return 'Consumidor';
  if (lower.includes('banc')) return 'Bancário';
  if (lower.includes('fam')) return 'Família';
  if (lower.includes('empres') || lower.includes('jurídica') || lower.includes('juridica')) {
    return 'Empresarial';
  }
  if (lower.includes('imob')) return 'Imobiliário';
  return 'Cível';
}

export function countFilledProfileFields(p: ClientFolderProfile): { filled: number; total: number } {
  if (p.clientType === 'corporate') {
    const checks = [
      p.fullName,
      p.cpfCnpj,
      p.legalRepName,
      p.legalRepCpf,
      p.email,
      p.phone,
      p.address,
    ];
    const filled = checks.filter((v) => String(v || '').trim().length > 0).length;
    return { filled, total: checks.length };
  }

  const checks = [
    p.fullName,
    p.rg,
    p.cpfCnpj,
    p.nationality,
    p.maritalStatus,
    p.profession,
    p.email,
    p.phone,
    p.address,
  ];
  const filled = checks.filter((v) => String(v || '').trim().length > 0).length;
  return { filled, total: checks.length };
}

/**
 * Redimensiona e recorta a foto de perfil do cliente em quadrado 240x240 JPEG leve (~15KB)
 * para armazenamento instantâneo no Supabase sem sobrecarregar o banco.
 */
export function compressClientAvatar(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Falha ao ler imagem do cliente.'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Formato de imagem inválido.'));
      img.onload = () => {
        const size = 240;
        const canvas = document.createElement('canvas');
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result || ''));
          return;
        }
        const minSide = Math.min(img.width, img.height);
        const sx = (img.width - minSide) / 2;
        const sy = (img.height - minSide) / 2;
        ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, size, size);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  });
}
