import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import type { OfficePartner, OfficeSettings } from '@/lib/types';

export const OFFICE_CONFIG_STORAGE_KEY = 'ts_advbox_office_settings_v4';
export const OFFICE_CONFIG_UPDATED_EVENT = 'ts-office-config-updated';
export const OFFICE_BRANDING_BUCKET = 'office-branding';

export const DEFAULT_PARTNERS: OfficePartner[] = [
  {
    id: 'partner-washington',
    name: 'ANTONIO WASHINGTON DE SOUZA TORRES',
    oab: 'OAB/SP 432.030',
    role: 'Sócio',
  },
  {
    id: 'partner-marcio',
    name: 'MARCIO AUGUSTO FERREIRA DA SILVA',
    oab: 'OAB/SP 385.787',
    role: 'Sócio',
  },
];

export const TORRES_SILVA_FULL_CONFIG: OfficeSettings = {
  office_name: 'TORRES & SILVA ADVOGADOS ASSOCIADOS',
  oab_society_number: '54.315',
  cnpj: '55.698.582/0001-13',
  email: 'contato@torressilvaadvocacia.com.br',
  phone: '(11) 99559-6194',
  website: 'www.torressilvaadvocacia.com.br',
  instagram: '@torres_e_silva',
  lawyer_name: 'ANTONIO WASHINGTON DE SOUZA TORRES e MARCIO AUGUSTO FERREIRA DA SILVA',
  oab_number: 'OAB/SP 432.030 e OAB/SP 385.787',
  partners_representation:
    'ANTONIO WASHINGTON DE SOUZA TORRES (OAB/SP 432.030) e MARCIO AUGUSTO FERREIRA DA SILVA (OAB/SP 385.787)',
  partners: DEFAULT_PARTNERS,
  address: 'Rua Carlos Scalet, 58, Presidente Médici - Itu/SP - CEP: 13310-131',
  city_uf: 'Itu/SP',
  petition_city_uf: 'Osasco/SP',
  pix_key: '55.698.582/0001-13',
  bank_name: 'NU PAGAMENTOS S/A - Instituição de Pagamento (Banco 260)',
  bank_agency: '0001',
  bank_account: '262729597-7',
  logo_url: '/logo-torres-silva.jpg',
  header_image_url: '/timbrado-header.png',
  watermark_image_url: '/timbrado-watermark.png',
  footer_image_url: '/timbrado-footer.png',
  default_fee_model: 'misto',
  default_fee_percent: '20',
  default_oab_table_ref:
    'Item 4.1 (Procedimento Ordinário) da Tabela de Honorários da OAB/SP vigente em 2026',
  default_consider_recesso: true,
};

export function formatPartnersRepresentation(partners: OfficePartner[]): string {
  const valid = partners.filter((p) => p.name.trim());
  if (valid.length === 0) return TORRES_SILVA_FULL_CONFIG.partners_representation || '';
  const items = valid.map((p) => (p.oab.trim() ? `${p.name.trim()} (${p.oab.trim()})` : p.name.trim()));
  if (items.length === 1) return items[0];
  return `${items.slice(0, -1).join(', ')} e ${items[items.length - 1]}`;
}

export function mergeWithOfficeDefaults(partial?: Partial<OfficeSettings> | null): OfficeSettings {
  if (!partial) return { ...TORRES_SILVA_FULL_CONFIG, partners: [...DEFAULT_PARTNERS] };

  const isPlaceholderOab = !partial.oab_number || partial.oab_number.trim() === 'OAB/SP';
  const isOldAddress = !partial.address || /andrad/i.test(partial.address);
  const partners =
    Array.isArray(partial.partners) && partial.partners.length > 0
      ? partial.partners
      : DEFAULT_PARTNERS;

  return {
    ...TORRES_SILVA_FULL_CONFIG,
    ...partial,
    office_name: partial.office_name?.trim() || TORRES_SILVA_FULL_CONFIG.office_name,
    oab_society_number: partial.oab_society_number?.trim() || TORRES_SILVA_FULL_CONFIG.oab_society_number,
    cnpj: partial.cnpj?.trim() || TORRES_SILVA_FULL_CONFIG.cnpj,
    email: partial.email?.trim() || TORRES_SILVA_FULL_CONFIG.email,
    phone: partial.phone?.trim() || TORRES_SILVA_FULL_CONFIG.phone,
    website: partial.website?.trim() || TORRES_SILVA_FULL_CONFIG.website,
    instagram: partial.instagram?.trim() || TORRES_SILVA_FULL_CONFIG.instagram,
    lawyer_name: partial.lawyer_name?.trim() || TORRES_SILVA_FULL_CONFIG.lawyer_name,
    oab_number: isPlaceholderOab ? TORRES_SILVA_FULL_CONFIG.oab_number : (partial.oab_number || TORRES_SILVA_FULL_CONFIG.oab_number),
    partners,
    partners_representation:
      partial.partners_representation?.trim() || formatPartnersRepresentation(partners),
    address: isOldAddress ? TORRES_SILVA_FULL_CONFIG.address : (partial.address || TORRES_SILVA_FULL_CONFIG.address),
    city_uf:
      partial.city_uf && partial.city_uf !== 'São Paulo/SP'
        ? partial.city_uf
        : TORRES_SILVA_FULL_CONFIG.city_uf,
    petition_city_uf: partial.petition_city_uf?.trim() || TORRES_SILVA_FULL_CONFIG.petition_city_uf,
    pix_key: partial.pix_key?.trim() || TORRES_SILVA_FULL_CONFIG.pix_key,
    bank_name: partial.bank_name?.trim() || TORRES_SILVA_FULL_CONFIG.bank_name,
    bank_agency: partial.bank_agency?.trim() || TORRES_SILVA_FULL_CONFIG.bank_agency,
    bank_account: partial.bank_account?.trim() || TORRES_SILVA_FULL_CONFIG.bank_account,
    logo_url: partial.logo_url?.trim() || TORRES_SILVA_FULL_CONFIG.logo_url,
    header_image_url: partial.header_image_url?.trim() || TORRES_SILVA_FULL_CONFIG.header_image_url,
    watermark_image_url:
      partial.watermark_image_url?.trim() || TORRES_SILVA_FULL_CONFIG.watermark_image_url,
    footer_image_url: partial.footer_image_url?.trim() || TORRES_SILVA_FULL_CONFIG.footer_image_url,
    default_fee_model: partial.default_fee_model || TORRES_SILVA_FULL_CONFIG.default_fee_model,
    default_fee_percent: partial.default_fee_percent || TORRES_SILVA_FULL_CONFIG.default_fee_percent,
    default_oab_table_ref:
      partial.default_oab_table_ref !== undefined
        ? partial.default_oab_table_ref
        : TORRES_SILVA_FULL_CONFIG.default_oab_table_ref,
    default_consider_recesso:
      partial.default_consider_recesso !== undefined
        ? partial.default_consider_recesso
        : TORRES_SILVA_FULL_CONFIG.default_consider_recesso,
  };
}

export function readOfficeConfigLocal(): OfficeSettings {
  if (typeof window === 'undefined') return mergeWithOfficeDefaults(null);
  try {
    const raw = localStorage.getItem(OFFICE_CONFIG_STORAGE_KEY);
    if (raw) {
      return mergeWithOfficeDefaults(JSON.parse(raw) as Partial<OfficeSettings>);
    }
  } catch {
    // ignora
  }
  return mergeWithOfficeDefaults(null);
}

export function writeOfficeConfigLocal(config: OfficeSettings): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(OFFICE_CONFIG_STORAGE_KEY, JSON.stringify(config));
    window.dispatchEvent(new CustomEvent(OFFICE_CONFIG_UPDATED_EVENT, { detail: config }));
  } catch {
    // ignora quota
  }
}

export async function loadOfficeConfig(): Promise<{
  config: OfficeSettings;
  storageMode: 'supabase' | 'local';
}> {
  const localCfg = readOfficeConfigLocal();

  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from('office_settings')
        .select('*')
        .limit(1)
        .maybeSingle();

      if (!error && data) {
        // Mescla com local (caso o schema ainda não tenha as colunas novas)
        const merged = mergeWithOfficeDefaults({
          ...localCfg,
          ...(data as Partial<OfficeSettings>),
          // Preserva imagens/campos estendidos salvos localmente se a coluna ainda não existir no DB
          logo_url: (data as Partial<OfficeSettings>).logo_url || localCfg.logo_url,
          header_image_url:
            (data as Partial<OfficeSettings>).header_image_url || localCfg.header_image_url,
          watermark_image_url:
            (data as Partial<OfficeSettings>).watermark_image_url || localCfg.watermark_image_url,
          footer_image_url:
            (data as Partial<OfficeSettings>).footer_image_url || localCfg.footer_image_url,
          pix_key: (data as Partial<OfficeSettings>).pix_key || localCfg.pix_key,
          bank_name: (data as Partial<OfficeSettings>).bank_name || localCfg.bank_name,
          bank_agency: (data as Partial<OfficeSettings>).bank_agency || localCfg.bank_agency,
          bank_account: (data as Partial<OfficeSettings>).bank_account || localCfg.bank_account,
          oab_society_number:
            (data as Partial<OfficeSettings>).oab_society_number || localCfg.oab_society_number,
          partners:
            Array.isArray((data as Partial<OfficeSettings>).partners) &&
            ((data as Partial<OfficeSettings>).partners?.length || 0) > 0
              ? (data as Partial<OfficeSettings>).partners
              : localCfg.partners,
          partners_representation:
            (data as Partial<OfficeSettings>).partners_representation ||
            localCfg.partners_representation,
        });
        writeOfficeConfigLocal(merged);
        const hasExtendedCols = 'pix_key' in (data as Record<string, unknown>);
        return { config: merged, storageMode: hasExtendedCols ? 'supabase' : 'local' };
      }
      if (!error && !data) {
        return { config: localCfg, storageMode: 'supabase' };
      }
    } catch {
      // fallback local
    }
  }

  return { config: localCfg, storageMode: 'local' };
}

export async function saveOfficeConfig(config: OfficeSettings): Promise<{
  saved: OfficeSettings;
  storageMode: 'supabase' | 'local';
  warning?: string;
}> {
  const normalized: OfficeSettings = {
    ...config,
    partners_representation:
      config.partners && config.partners.length > 0
        ? formatPartnersRepresentation(config.partners)
        : config.partners_representation || '',
    lawyer_name:
      config.partners && config.partners.length > 0
        ? config.partners.map((p) => p.name.trim()).filter(Boolean).join(' e ')
        : config.lawyer_name,
    oab_number:
      config.partners && config.partners.length > 0
        ? config.partners.map((p) => p.oab.trim()).filter(Boolean).join(' e ')
        : config.oab_number,
  };

  writeOfficeConfigLocal(normalized);

  if (!isSupabaseConfigured) {
    return { saved: normalized, storageMode: 'local' };
  }

  const extendedPayload = {
    office_name: normalized.office_name,
    oab_society_number: normalized.oab_society_number || '',
    cnpj: normalized.cnpj,
    email: normalized.email,
    phone: normalized.phone,
    website: normalized.website || '',
    instagram: normalized.instagram || '',
    lawyer_name: normalized.lawyer_name,
    oab_number: normalized.oab_number,
    partners_representation: normalized.partners_representation || '',
    partners: normalized.partners || [],
    address: normalized.address,
    city_uf: normalized.city_uf,
    petition_city_uf: normalized.petition_city_uf || 'Osasco/SP',
    pix_key: normalized.pix_key || '',
    bank_name: normalized.bank_name || '',
    bank_agency: normalized.bank_agency || '',
    bank_account: normalized.bank_account || '',
    logo_url: normalized.logo_url || '/logo-torres-silva.jpg',
    header_image_url: normalized.header_image_url || '/timbrado-header.png',
    watermark_image_url: normalized.watermark_image_url || '/timbrado-watermark.png',
    footer_image_url: normalized.footer_image_url || '/timbrado-footer.png',
    default_fee_model: normalized.default_fee_model || 'misto',
    default_fee_percent: normalized.default_fee_percent || '20',
    default_oab_table_ref: normalized.default_oab_table_ref || '',
    default_consider_recesso: normalized.default_consider_recesso ?? true,
    updated_at: new Date().toISOString(),
  };

  const corePayload = {
    office_name: normalized.office_name,
    cnpj: normalized.cnpj,
    email: normalized.email,
    phone: normalized.phone,
    lawyer_name: normalized.lawyer_name,
    oab_number: normalized.oab_number,
    address: normalized.address,
    city_uf: normalized.city_uf,
    updated_at: new Date().toISOString(),
  };

  try {
    if (normalized.id) {
      const { error } = await supabase
        .from('office_settings')
        .update(extendedPayload)
        .eq('id', normalized.id);
      if (!error) return { saved: normalized, storageMode: 'supabase' };

      if (/column|schema cache/i.test(error.message)) {
        await supabase.from('office_settings').update(corePayload).eq('id', normalized.id);
        return {
          saved: normalized,
          storageMode: 'local',
          warning:
            'Dados básicos salvos no Supabase e branding/PIX salvos localmente. Execute src/lib/office_settings_schema.sql para sincronizar tudo na nuvem.',
        };
      }
      throw error;
    } else {
      const { data, error } = await supabase
        .from('office_settings')
        .insert(extendedPayload)
        .select('id')
        .single();
      if (!error && data?.id) {
        const withId = { ...normalized, id: data.id };
        writeOfficeConfigLocal(withId);
        return { saved: withId, storageMode: 'supabase' };
      }

      if (error && /column|schema cache/i.test(error.message)) {
        const { data: fb } = await supabase
          .from('office_settings')
          .insert(corePayload)
          .select('id')
          .single();
        const withId = fb?.id ? { ...normalized, id: fb.id } : normalized;
        writeOfficeConfigLocal(withId);
        return {
          saved: withId,
          storageMode: 'local',
          warning:
            'Dados básicos salvos no Supabase e branding/PIX salvos localmente. Execute src/lib/office_settings_schema.sql para sincronizar tudo na nuvem.',
        };
      }
      if (error) throw error;
    }
  } catch (err) {
    console.warn('Erro ao salvar configurações no Supabase (mantido localmente):', err);
  }

  return { saved: normalized, storageMode: 'local' };
}

export async function uploadOfficeAsset(
  file: File,
  slot: 'logo' | 'header' | 'watermark' | 'footer'
): Promise<string> {
  // Tenta subir para o bucket público `office-branding` no Supabase Storage
  if (isSupabaseConfigured) {
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || 'png';
      const path = `${slot}_${Date.now()}.${ext}`;
      const { error } = await supabase.storage
        .from(OFFICE_BRANDING_BUCKET)
        .upload(path, file, { upsert: true });
      if (!error) {
        const { data } = supabase.storage.from(OFFICE_BRANDING_BUCKET).getPublicUrl(path);
        if (data?.publicUrl) return data.publicUrl;
      }
    } catch {
      // fallback data URL
    }
  }

  // Fallback imediato via Data URL (para funcionar mesmo antes de rodar o SQL do bucket)
  return new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Falha ao ler arquivo de imagem.'));
    reader.readAsDataURL(file);
  });
}
