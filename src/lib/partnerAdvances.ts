import { DEFAULT_PARTNERS } from '@/lib/officeConfig';
import { normalizeClientName } from '@/lib/unifiedClientDirectory';
import type { FinancialEntry, FinancialEntryType, OfficePartner } from '@/lib/types';

export interface PartnerAdvanceOption {
  id: string;
  shortLabel: string;
  fullName: string;
  oab: string;
}

/**
 * Gera um rótulo curto amigável (ex.: "Dr. Washington", "Dr. Márcio") a partir do nome completo do sócio.
 */
export function buildPartnerShortLabel(partner: Pick<OfficePartner, 'id' | 'name'>): string {
  const norm = normalizeClientName(partner.name);
  if (partner.id === 'partner-washington' || norm.includes('washington')) {
    return 'Dr. Washington';
  }
  if (partner.id === 'partner-marcio' || norm.includes('marcio')) {
    return 'Dr. Márcio';
  }
  const firstToken = partner.name.trim().split(/\s+/)[0] || partner.name.trim();
  if (!firstToken) return 'Sócio';
  const capitalized = firstToken.charAt(0).toUpperCase() + firstToken.slice(1).toLowerCase();
  return `Dr. ${capitalized}`;
}

/**
 * Lista normalizada dos sócios configurados no escritório (padrão: Dr. Washington e Dr. Márcio).
 */
export function buildPartnerAdvanceOptions(partners?: OfficePartner[] | null): PartnerAdvanceOption[] {
  const source = Array.isArray(partners) && partners.length > 0 ? partners : DEFAULT_PARTNERS;
  return source
    .filter((p) => p.name && p.name.trim().length > 0)
    .map((p) => ({
      id: p.id,
      shortLabel: buildPartnerShortLabel(p),
      fullName: p.name.trim(),
      oab: p.oab?.trim() || '',
    }));
}

/**
 * Verifica se um tipo de lançamento representa saída de caixa (despesa operacional ou adiantamento a sócio).
 */
export function isCashOutflowType(entryType: FinancialEntryType): boolean {
  return entryType === 'despesa' || entryType === 'adiantamento';
}

/**
 * Monta o installment_label padronizado para adiantamentos (também usado como fallback seguro de banco).
 */
export function buildPartnerAdvanceLabel(partnerShortLabel?: string): string {
  const clean = (partnerShortLabel || '').trim();
  return clean ? `Adiantamento • ${clean}` : 'Adiantamento Sócio';
}

/**
 * Identifica qual sócio recebeu o adiantamento a partir de um lançamento financeiro ou texto bancário.
 * Compartilhado com o futuro módulo de Prestação de Contas / Rateio entre Sócios.
 */
export function matchPartnerFromText(
  text: string,
  options: PartnerAdvanceOption[]
): PartnerAdvanceOption | null {
  const norm = normalizeClientName(text);
  if (!norm) return null;

  for (const opt of options) {
    const shortNorm = normalizeClientName(opt.shortLabel).replace(/^dr\s+/, '');
    const fullNorm = normalizeClientName(opt.fullName);
    if (shortNorm && norm.includes(shortNorm)) return opt;
    if (fullNorm && norm.includes(fullNorm)) return opt;

    // Checa tokens significativos do nome completo (mín. 2 tokens em comum ou sobrenome distintivo)
    const tokens = fullNorm.split(' ').filter((t) => t.length >= 4);
    const hits = tokens.filter((t) => norm.includes(t));
    if (hits.length >= 2) return opt;
  }

  return null;
}

export function resolvePartnerForEntry(
  entry: Pick<FinancialEntry, 'client_name' | 'installment_label' | 'description' | 'notes'>,
  options: PartnerAdvanceOption[]
): PartnerAdvanceOption | null {
  const combined = [
    entry.client_name,
    entry.installment_label,
    entry.description,
    entry.notes,
  ]
    .filter(Boolean)
    .join(' ');
  return matchPartnerFromText(combined, options);
}
