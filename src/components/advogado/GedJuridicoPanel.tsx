'use client';

import { useState, useEffect, useMemo, useRef } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Library,
  Plus,
  Search,
  Star,
  FileText,
  Upload,
  Download,
  Copy,
  Check,
  Printer,
  Pencil,
  Trash2,
  X,
  Database,
  Sparkles,
  ExternalLink,
  CopyPlus,
  Scale,
  Award,
  BookOpen,
  ShieldCheck,
  Paperclip,
  Eye,
} from 'lucide-react';
import { supabase, isSupabaseConfigured } from '@/lib/supabaseClient';
import { loadOfficeConfig, TORRES_SILVA_FULL_CONFIG } from '@/lib/officeConfig';
import ExecucaoGeneratorPanel from '@/components/advogado/ExecucaoGeneratorPanel';
import CumprimentoPrazoGeneratorPanel from '@/components/advogado/CumprimentoPrazoGeneratorPanel';
import type { ClienteCadastrado, OfficeSettings, ProcessoAtivo } from '@/lib/types';
import {
  GED_AREAS,
  GED_CATEGORIES,
  GED_SUBTYPES_BY_CATEGORY,
  GED_TEMPLATE_VARIABLES,
  buildOfficialCorporateAdvisoryGedDoc,
  buildWordDocHtml,
  getStarterGedDocuments,
  renderGedTemplate,
  type GedCategory,
  type GedDocument,
  type GedGovernanceStatus,
} from '@/lib/gedTemplates';

const LOCAL_STORAGE_KEY = 'ts_advbox_ged_documentos_v1';
const GED_BUCKET = 'ged-acervo';

function bumpVersion(ver: string): string {
  const m = String(ver || 'v1.0').match(/^v?(\d+)\.(\d+)$/i);
  if (!m) return 'v1.1';
  return `v${m[1]}.${parseInt(m[2], 10) + 1}`;
}

function sanitizeFileName(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9._-]+/g, '_')
    .slice(0, 120);
}

const STATUS_BADGES: Record<GedGovernanceStatus, { label: string; cls: string }> = {
  aprovado: {
    label: 'Oficial T&S',
    cls: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30',
  },
  revisao: {
    label: 'Em Revisão',
    cls: 'bg-amber-500/15 text-amber-800 dark:text-amber-300 border border-amber-500/30',
  },
  arquivado: {
    label: 'Arquivado',
    cls: 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-slate-300 dark:border-slate-700',
  },
};

export default function GedJuridicoPanel() {
  const searchParams = useSearchParams();
  const prazoIdFromUrl = searchParams.get('prazoId');
  const [workspaceMode, setWorkspaceMode] = useState<'gerador' | 'acervo'>('gerador');

  useEffect(() => {
    if (!prazoIdFromUrl) return;
    const timer = setTimeout(() => setWorkspaceMode('gerador'), 0);
    return () => clearTimeout(timer);
  }, [prazoIdFromUrl]);
  const [docs, setDocs] = useState<GedDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [storageMode, setStorageMode] = useState<'supabase' | 'local'>('supabase');
  const [driveGedEnabled, setDriveGedEnabled] = useState(false);
  const [currentAuthor, setCurrentAuthor] = useState('Torres & Silva Advogados');

  useEffect(() => {
    let cancelled = false;
    const checkDriveGed = async () => {
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!token || cancelled) return;
        const res = await fetch('/api/connectors/status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok || cancelled) return;
        const json = await res.json();
        if (!cancelled && json?.googleDrive) {
          setDriveGedEnabled(
            Boolean(json.googleDrive.connected && json.googleDrive.autoSyncGed)
          );
        }
      } catch {
        // ignora
      }
    };
    void checkDriveGed();
    return () => {
      cancelled = true;
    };
  }, []);
  const [officeCfg, setOfficeCfg] = useState<OfficeSettings>(TORRES_SILVA_FULL_CONFIG);

  // Carteira (para auto-preenchimento de modelos)
  const [lawsuits, setLawsuits] = useState<ProcessoAtivo[]>([]);
  const [clients, setClients] = useState<ClienteCadastrado[]>([]);

  // Filtros
  const [categoryFilter, setCategoryFilter] = useState<'all' | GedCategory>('all');
  const [areaFilter, setAreaFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | GedGovernanceStatus>('all');
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  // Modal Criar / Editar
  const [showEditorModal, setShowEditorModal] = useState(false);
  const [editingDoc, setEditingDoc] = useState<GedDocument | null>(null);
  const [savingDoc, setSavingDoc] = useState(false);

  const [fTitulo, setFTitulo] = useState('');
  const [fCategoria, setFCategoria] = useState<GedCategory>('peca');
  const [fSubtipo, setFSubtipo] = useState('');
  const [fArea, setFArea] = useState('Cível');
  const [fStatus, setFStatus] = useState<GedGovernanceStatus>('aprovado');
  const [fVersao, setFVersao] = useState('v1.0');
  const [fResumo, setFResumo] = useState('');
  const [fConteudo, setFConteudo] = useState('');
  const [fTagsText, setFTagsText] = useState('');
  const [fFavorito, setFFavorito] = useState(false);
  const [fTribunal, setFTribunal] = useState('');
  const [fRelator, setFRelator] = useState('');
  const [fProcRef, setFProcRef] = useState('');
  const [fDataJulg, setFDataJulg] = useState('');
  const [fResultado, setFResultado] = useState('');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [removeExistingFile, setRemoveExistingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const contentTextareaRef = useRef<HTMLTextAreaElement | null>(null);

  // Drawer Usar / Visualizar / Exportar
  const [activeDoc, setActiveDoc] = useState<GedDocument | null>(null);
  const [selectedLawsuitId, setSelectedLawsuitId] = useState('');
  const [selectedClientId, setSelectedClientId] = useState('');
  const [customRenderedText, setCustomRenderedText] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [signedFileUrl, setSignedFileUrl] = useState<string | null>(null);
  const [loadingFileUrl, setLoadingFileUrl] = useState(false);
  const [exportingDocx, setExportingDocx] = useState(false);

  // Persistência local auxiliar
  const saveLocal = (list: GedDocument[]) => {
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(list));
    } catch {
      // ignora quota
    }
  };

  // Carrega GED + Carteira
  useEffect(() => {
    const loadAll = async () => {
      setLoading(true);
      loadOfficeConfig().then(({ config }) => setOfficeCfg(config));

      // Perfil do advogado logado
      if (isSupabaseConfigured) {
        try {
          const {
            data: { user },
          } = await supabase.auth.getUser();
          if (user) {
            const { data: uRow } = await supabase
              .from('users')
              .select('full_name')
              .eq('id', user.id)
              .maybeSingle();
            if (uRow?.full_name) setCurrentAuthor(uRow.full_name);
            else if (user.user_metadata?.full_name) setCurrentAuthor(user.user_metadata.full_name);
          }
        } catch {
          // fallback padrão
        }
      }

      // Carrega Clientes e Processos para o motor de auto-preenchimento
      if (isSupabaseConfigured) {
        try {
          const [cliRes, lawRes] = await Promise.all([
            supabase
              .from('clients')
              .select('id, cpf_cnpj, client_type, created_at, users(full_name, email, phone, lgpd_consent)')
              .order('created_at', { ascending: false }),
            supabase
              .from('lawsuits')
              .select(
                'id, process_number, court, comarca, lawsuit_class, status, client_id, value_of_cause, distribution_date, active_parties, passive_parties, clients(id, users(full_name))'
              ),
          ]);

          if (cliRes.data) {
            const mappedClients: ClienteCadastrado[] = cliRes.data.map((c: Record<string, unknown>) => {
              const uRaw = c.users as Record<string, unknown> | Record<string, unknown>[] | null;
              const u = Array.isArray(uRaw) ? uRaw[0] : uRaw;
              return {
                id: String(c.id),
                client_name: String(u?.full_name || 'Cliente'),
                client_email: String(u?.email || ''),
                client_phone: String(u?.phone || ''),
                cpf_cnpj: String(c.cpf_cnpj || ''),
                client_type: (c.client_type === 'corporate' ? 'corporate' : 'individual'),
                lgpd_consent: Boolean(u?.lgpd_consent ?? true),
                created_at: String(c.created_at || ''),
              };
            });
            setClients(mappedClients);
          }

          if (lawRes.data) {
            const mappedLawsuits: ProcessoAtivo[] = lawRes.data.map((l: Record<string, unknown>) => {
              const cRaw = l.clients as Record<string, unknown> | Record<string, unknown>[] | null;
              const cObj = Array.isArray(cRaw) ? cRaw[0] : cRaw;
              const uRaw = cObj?.users as Record<string, unknown> | Record<string, unknown>[] | null;
              const uObj = Array.isArray(uRaw) ? uRaw[0] : uRaw;
              return {
                id: String(l.id),
                process_number: String(l.process_number || ''),
                court: String(l.court || ''),
                comarca: String(l.comarca || ''),
                lawsuit_class: String(l.lawsuit_class || ''),
                status: (l.status as ProcessoAtivo['status']) || 'Ativo',
                client_id: String(l.client_id || ''),
                client_name: String(uObj?.full_name || 'Cliente'),
                value_of_cause: l.value_of_cause ? String(l.value_of_cause) : null,
                distribution_date: l.distribution_date ? String(l.distribution_date) : null,
                active_parties: l.active_parties ? String(l.active_parties) : null,
                passive_parties: l.passive_parties ? String(l.passive_parties) : null,
              };
            });
            setLawsuits(mappedLawsuits);
          }
        } catch (err) {
          console.warn('Erro ao carregar carteira para o GED:', err);
        }
      }

      // Carrega acervo GED
      if (isSupabaseConfigured) {
        try {
          const { data, error } = await supabase
            .from('ged_documentos')
            .select('*')
            .order('favorito', { ascending: false })
            .order('updated_at', { ascending: false });

          if (error) throw error;

          setStorageMode('supabase');
          if (data && data.length > 0) {
            const loaded = data as GedDocument[];
            const hasAdvisory = loaded.some((d) =>
              /assessoria\s+jur[ií]dica\s+empresarial/i.test(d.titulo || '')
            );
            if (!hasAdvisory) {
              const advisoryTpl = buildOfficialCorporateAdvisoryGedDoc();
              const { data: insertedAdv, error: insAdvErr } = await supabase
                .from('ged_documentos')
                .insert([
                  {
                    titulo: advisoryTpl.titulo,
                    categoria: advisoryTpl.categoria,
                    subtipo: advisoryTpl.subtipo,
                    area: advisoryTpl.area,
                    status_governanca: advisoryTpl.status_governanca,
                    versao: advisoryTpl.versao,
                    resumo: advisoryTpl.resumo,
                    conteudo_texto: advisoryTpl.conteudo_texto,
                    tags: advisoryTpl.tags,
                    favorito: advisoryTpl.favorito,
                    vezes_usado: 0,
                    autor_nome: advisoryTpl.autor_nome,
                  },
                ])
                .select('*')
                .single();
              if (!insAdvErr && insertedAdv) {
                setDocs([insertedAdv as GedDocument, ...loaded]);
              } else {
                setDocs([advisoryTpl, ...loaded]);
              }
            } else {
              setDocs(loaded);
            }
          } else {
            // Se a tabela existe mas ainda está vazia, sugere os modelos iniciais prontos para salvar ou usar
            setDocs(getStarterGedDocuments());
          }
          setLoading(false);
          return;
        } catch (err) {
          console.warn('Tabela ged_documentos ainda não criada, operando em modo local:', err);
        }
      }

      // Fallback localStorage
      setStorageMode('local');
      try {
        const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw) as GedDocument[];
          if (Array.isArray(parsed) && parsed.length > 0) {
            setDocs(parsed);
            setLoading(false);
            return;
          }
        }
      } catch {
        // ignora erro de parse
      }
      const starters = getStarterGedDocuments();
      setDocs(starters);
      saveLocal(starters);
      setLoading(false);
    };

    loadAll();
  }, []);

  // Recalcula o texto renderizado ao abrir drawer ou mudar cliente/processo selecionado
  const buildContextFromSelection = (lawsuitId: string, clientId: string) => {
    const ls = lawsuits.find((l) => l.id === lawsuitId);
    const cli = clients.find((c) => c.id === (ls?.client_id || clientId));
    return {
      cliente: ls?.client_name || cli?.client_name || '',
      cpfCnpj: cli?.cpf_cnpj || '',
      processo: ls?.process_number || '',
      vara: ls?.court || '',
      comarca: ls?.comarca || '',
      classe: ls?.lawsuit_class || '',
      autor: ls?.active_parties || ls?.client_name || cli?.client_name || '',
      reu: ls?.passive_parties || '',
      valorCausa: ls?.value_of_cause || '',
    };
  };

  const openUseDrawer = async (doc: GedDocument) => {
    setActiveDoc(doc);
    setSelectedLawsuitId('');
    setSelectedClientId('');
    setCustomRenderedText(renderGedTemplate(doc.conteudo_texto || '', {}));
    setSignedFileUrl(null);

    if (doc.arquivo_path?.startsWith('drive:') && doc.arquivo_url) {
      setSignedFileUrl(doc.arquivo_url);
    } else if (doc.arquivo_path && storageMode === 'supabase' && isSupabaseConfigured) {
      setLoadingFileUrl(true);
      try {
        const { data } = await supabase.storage
          .from(GED_BUCKET)
          .createSignedUrl(doc.arquivo_path, 3600);
        if (data?.signedUrl) {
          setSignedFileUrl(data.signedUrl);
        }
      } catch {
        setSignedFileUrl(doc.arquivo_url || null);
      } finally {
        setLoadingFileUrl(false);
      }
    } else if (doc.arquivo_url) {
      setSignedFileUrl(doc.arquivo_url);
    }
  };

  const handleSelectLawsuitInDrawer = (lawsuitId: string) => {
    setSelectedLawsuitId(lawsuitId);
    const ls = lawsuits.find((l) => l.id === lawsuitId);
    if (ls?.client_id) setSelectedClientId(ls.client_id);
    if (activeDoc) {
      const ctx = buildContextFromSelection(lawsuitId, ls?.client_id || selectedClientId);
      setCustomRenderedText(renderGedTemplate(activeDoc.conteudo_texto || '', ctx));
    }
  };

  const handleSelectClientInDrawer = (clientId: string) => {
    setSelectedClientId(clientId);
    setSelectedLawsuitId('');
    if (activeDoc) {
      const ctx = buildContextFromSelection('', clientId);
      setCustomRenderedText(renderGedTemplate(activeDoc.conteudo_texto || '', ctx));
    }
  };

  const incrementUsage = async (doc: GedDocument) => {
    const nextCount = (doc.vezes_usado || 0) + 1;
    setDocs((prev) => {
      const next = prev.map((d) => (d.id === doc.id ? { ...d, vezes_usado: nextCount } : d));
      if (storageMode === 'local') saveLocal(next);
      return next;
    });
    setActiveDoc((prev) => (prev && prev.id === doc.id ? { ...prev, vezes_usado: nextCount } : prev));

    if (storageMode === 'supabase' && isSupabaseConfigured && !doc.id.startsWith('starter-ged-')) {
      await supabase.from('ged_documentos').update({ vezes_usado: nextCount }).eq('id', doc.id);
    }
  };

  const handleCopyRendered = async () => {
    if (!activeDoc || !customRenderedText) return;
    await navigator.clipboard?.writeText(customRenderedText);
    setCopiedId(activeDoc.id);
    setTimeout(() => setCopiedId(null), 1800);
    await incrementUsage(activeDoc);
  };

  const handleDownloadWord = async () => {
    if (!activeDoc || !customRenderedText || exportingDocx) return;
    setExportingDocx(true);
    try {
      // Gera .docx nativo usando o arquivo oficial "TORRES & SILVA - TEMPLATE - 2027.docx"
      // preservando 100% da logo, marca d'água em alta resolução, rodapé e assinaturas lado a lado!
      const res = await fetch('/api/ged/export-docx', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: activeDoc.titulo,
          content: customRenderedText,
        }),
      });

      if (!res.ok) {
        const errPayload = await res.json().catch(() => ({}));
        throw new Error(errPayload.error || 'Falha ao gerar arquivo .docx timbrado.');
      }

      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${sanitizeFileName(activeDoc.titulo) || 'Peticao_Torres_Silva'}.docx`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      await incrementUsage(activeDoc);
    } catch (err: unknown) {
      console.warn('Fallback para exportação .doc HTML:', err);
      const html = buildWordDocHtml(activeDoc.titulo, customRenderedText);
      const blob = new Blob(['\ufeff', html], { type: 'application/msword;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${sanitizeFileName(activeDoc.titulo) || 'peca_torres_silva'}.doc`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      await incrementUsage(activeDoc);
    } finally {
      setExportingDocx(false);
    }
  };

  const handlePrintPdf = async () => {
    if (!activeDoc) return;
    await incrementUsage(activeDoc);
    window.print();
  };

  // Abre modal de criação/edição
  const openCreateModal = (presetCategory?: GedCategory) => {
    const cat = presetCategory || (categoryFilter !== 'all' ? categoryFilter : 'peca');
    setEditingDoc(null);
    setFTitulo('');
    setFCategoria(cat);
    setFSubtipo(GED_SUBTYPES_BY_CATEGORY[cat][0] || '');
    setFArea('Cível');
    setFStatus('aprovado');
    setFVersao('v1.0');
    setFResumo('');
    setFConteudo('');
    setFTagsText('');
    setFFavorito(false);
    setFTribunal('');
    setFRelator('');
    setFProcRef('');
    setFDataJulg('');
    setFResultado('');
    setSelectedFile(null);
    setRemoveExistingFile(false);
    setShowEditorModal(true);
  };

  const openEditModal = (doc: GedDocument, asNewVersion = false) => {
    setEditingDoc(asNewVersion ? null : doc);
    setFTitulo(asNewVersion ? `${doc.titulo} (${bumpVersion(doc.versao)})` : doc.titulo);
    setFCategoria(doc.categoria);
    setFSubtipo(doc.subtipo || '');
    setFArea(doc.area || 'Cível');
    setFStatus(doc.status_governanca);
    setFVersao(asNewVersion ? bumpVersion(doc.versao) : doc.versao || 'v1.0');
    setFResumo(doc.resumo || '');
    setFConteudo(doc.conteudo_texto || '');
    setFTagsText((doc.tags || []).join(', '));
    setFFavorito(asNewVersion ? false : doc.favorito);
    setFTribunal(doc.tribunal || '');
    setFRelator(doc.relator_juiz || '');
    setFProcRef(doc.numero_processo_ref || '');
    setFDataJulg(doc.data_julgamento ? String(doc.data_julgamento).slice(0, 10) : '');
    setFResultado(doc.resultado || '');
    setSelectedFile(null);
    setRemoveExistingFile(false);
    setShowEditorModal(true);
  };

  const insertVariableToken = (token: string) => {
    const el = contentTextareaRef.current;
    if (!el) {
      setFConteudo((prev) => `${prev}${prev ? ' ' : ''}${token}`);
      return;
    }
    const start = el.selectionStart ?? fConteudo.length;
    const end = el.selectionEnd ?? fConteudo.length;
    const next = fConteudo.slice(0, start) + token + fConteudo.slice(end);
    setFConteudo(next);
    setTimeout(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    }, 10);
  };

  const handleSaveDoc = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fTitulo.trim() || savingDoc) return;
    setSavingDoc(true);

    try {
      const tags = fTagsText
        .split(/[,;]+/)
        .map((t) => t.trim().replace(/^#/, '').toLowerCase())
        .filter(Boolean);

      let arquivo_nome: string | null = removeExistingFile ? null : editingDoc?.arquivo_nome || null;
      let arquivo_path: string | null = removeExistingFile ? null : editingDoc?.arquivo_path || null;
      let arquivo_url: string | null = removeExistingFile ? null : editingDoc?.arquivo_url || null;
      let arquivo_mime: string | null = removeExistingFile ? null : editingDoc?.arquivo_mime || null;
      let arquivo_tamanho_kb: number | null = removeExistingFile
        ? null
        : editingDoc?.arquivo_tamanho_kb || null;

      // Upload do arquivo se houver (prioriza Google Drive 2 TB se conectado, com fallback para Supabase Storage)
      if (selectedFile) {
        arquivo_nome = selectedFile.name;
        arquivo_mime = selectedFile.type || 'application/octet-stream';
        arquivo_tamanho_kb = Math.max(1, Math.round(selectedFile.size / 1024));

        let uploadedToDrive = false;
        if (driveGedEnabled) {
          try {
            const { data: sessData } = await supabase.auth.getSession();
            const token = sessData.session?.access_token;
            if (token) {
              const fd = new FormData();
              fd.append('file', selectedFile);
              fd.append('scope', 'ged');
              fd.append('folderName', getCategoryMeta(fCategoria).label || fCategoria);
              fd.append('standardFileName', selectedFile.name);
              const upRes = await fetch('/api/connectors/google/drive/upload', {
                method: 'POST',
                headers: { Authorization: `Bearer ${token}` },
                body: fd,
              });
              const upJson = await upRes.json();
              if (upRes.ok && upJson?.success && upJson.webViewLink) {
                arquivo_path = `drive:${upJson.fileId}`;
                arquivo_url = upJson.webViewLink;
                uploadedToDrive = true;
              }
            }
          } catch {
            // fallback automático para Supabase Storage abaixo
          }
        }

        if (!uploadedToDrive) {
          if (storageMode === 'supabase' && isSupabaseConfigured) {
            const uniquePath = `${fCategoria}/${Date.now()}_${sanitizeFileName(selectedFile.name)}`;
            const { error: uploadErr } = await supabase.storage
              .from(GED_BUCKET)
              .upload(uniquePath, selectedFile, { upsert: true });

            if (uploadErr) {
              throw new Error(
                `Erro ao subir arquivo no Storage (${uploadErr.message}). Verifique se executou o script src/lib/ged_schema.sql no Supabase.`
              );
            }
            arquivo_path = uniquePath;
            arquivo_url = null;
          } else {
            // Modo local: guarda dataURL apenas para arquivos pequenos (< 1.5 MB)
            if (selectedFile.size <= 1_500_000) {
              arquivo_url = await new Promise<string>((resolve) => {
                const reader = new FileReader();
                reader.onload = () => resolve(String(reader.result || ''));
                reader.onerror = () => resolve('');
                reader.readAsDataURL(selectedFile);
              });
            } else {
              arquivo_url = null;
            }
            arquivo_path = null;
          }
        }
      }

      const payload = {
        titulo: fTitulo.trim(),
        categoria: fCategoria,
        subtipo: fSubtipo.trim(),
        area: fArea,
        status_governanca: fStatus,
        versao: fVersao.trim() || 'v1.0',
        resumo: fResumo.trim(),
        conteudo_texto: fConteudo,
        tags,
        favorito: fFavorito,
        tribunal: fTribunal.trim() || null,
        relator_juiz: fRelator.trim() || null,
        numero_processo_ref: fProcRef.trim() || null,
        data_julgamento: fDataJulg || null,
        resultado: fResultado.trim() || null,
        arquivo_nome,
        arquivo_path,
        arquivo_url,
        arquivo_mime,
        arquivo_tamanho_kb,
        autor_nome: currentAuthor,
        updated_at: new Date().toISOString(),
      };

      const isUpdatingRealSupabaseRow =
        storageMode === 'supabase' &&
        isSupabaseConfigured &&
        editingDoc &&
        !editingDoc.id.startsWith('starter-ged-');

      if (storageMode === 'supabase' && isSupabaseConfigured) {
        if (isUpdatingRealSupabaseRow && editingDoc) {
          const { data, error } = await supabase
            .from('ged_documentos')
            .update(payload)
            .eq('id', editingDoc.id)
            .select()
            .single();
          if (error) throw error;
          if (data) {
            setDocs((prev) => prev.map((d) => (d.id === editingDoc.id ? (data as GedDocument) : d)));
          }
        } else {
          const { data, error } = await supabase
            .from('ged_documentos')
            .insert({ ...payload, vezes_usado: 0 })
            .select()
            .single();
          if (error) throw error;
          if (data) {
            // Se era edição de um starter, substitui o starter na tela pelo registro oficial salvo
            setDocs((prev) => {
              const cleaned = editingDoc?.id.startsWith('starter-ged-')
                ? prev.filter((d) => d.id !== editingDoc.id)
                : prev;
              return [data as GedDocument, ...cleaned];
            });
          }
        }
      } else {
        const nowIso = new Date().toISOString();
        if (editingDoc) {
          const updated: GedDocument = { ...editingDoc, ...payload, updated_at: nowIso };
          setDocs((prev) => {
            const next = prev.map((d) => (d.id === editingDoc.id ? updated : d));
            saveLocal(next);
            return next;
          });
        } else {
          const created: GedDocument = {
            id: `ged-local-${Date.now()}`,
            vezes_usado: 0,
            created_at: nowIso,
            ...payload,
          };
          setDocs((prev) => {
            const next = [created, ...prev];
            saveLocal(next);
            return next;
          });
        }
      }

      setShowEditorModal(false);
      setEditingDoc(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro ao salvar documento no GED: ' + msg);
    } finally {
      setSavingDoc(false);
    }
  };

  const handleToggleFavorite = async (doc: GedDocument) => {
    const nextFav = !doc.favorito;
    setDocs((prev) => {
      const next = prev.map((d) => (d.id === doc.id ? { ...d, favorito: nextFav } : d));
      if (storageMode === 'local') saveLocal(next);
      return next;
    });
    if (storageMode === 'supabase' && isSupabaseConfigured && !doc.id.startsWith('starter-ged-')) {
      await supabase.from('ged_documentos').update({ favorito: nextFav }).eq('id', doc.id);
    }
  };

  const handleDeleteDoc = async (doc: GedDocument) => {
    if (!confirm(`Deseja realmente excluir "${doc.titulo}" do GED?`)) return;
    try {
      if (storageMode === 'supabase' && isSupabaseConfigured && !doc.id.startsWith('starter-ged-')) {
        if (doc.arquivo_path && !doc.arquivo_path.startsWith('drive:')) {
          await supabase.storage.from(GED_BUCKET).remove([doc.arquivo_path]).catch(() => {});
        }
        const { error } = await supabase.from('ged_documentos').delete().eq('id', doc.id);
        if (error) throw error;
      }
      setDocs((prev) => {
        const next = prev.filter((d) => d.id !== doc.id);
        if (storageMode === 'local') saveLocal(next);
        return next;
      });
      if (activeDoc?.id === doc.id) setActiveDoc(null);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      alert('Erro ao excluir documento: ' + msg);
    }
  };

  // KPIs
  const kpis = useMemo(() => {
    return {
      total: docs.length,
      pecas: docs.filter((d) => d.categoria === 'peca').length,
      precedentes: docs.filter((d) => d.categoria === 'sentenca_acordao').length,
      contratos: docs.filter((d) => d.categoria === 'contrato_procuracao').length,
      favoritos: docs.filter((d) => d.favorito).length,
    };
  }, [docs]);

  // Documentos filtrados
  const filteredDocs = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return docs.filter((d) => {
      if (categoryFilter !== 'all' && d.categoria !== categoryFilter) return false;
      if (areaFilter !== 'all' && d.area !== areaFilter) return false;
      if (statusFilter !== 'all' && d.status_governanca !== statusFilter) return false;
      if (onlyFavorites && !d.favorito) return false;
      if (q) {
        const hay = [
          d.titulo,
          d.subtipo,
          d.area,
          d.resumo,
          d.conteudo_texto,
          d.tribunal || '',
          d.relator_juiz || '',
          d.numero_processo_ref || '',
          d.arquivo_nome || '',
          ...(d.tags || []),
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [docs, categoryFilter, areaFilter, statusFilter, onlyFavorites, searchTerm]);

  const getCategoryMeta = (cat: GedCategory) =>
    GED_CATEGORIES.find((c) => c.id === cat) || GED_CATEGORIES[0];

  return (
    <>
      <main className="no-print flex-grow p-4 sm:p-6 space-y-5 overflow-y-auto">
        {/* Cabeçalho */}
        <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-serif font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Library className="h-6 w-6 text-[#b8975a]" />
              <span>Gerador de Petições</span>
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {workspaceMode === 'acervo' && (
              <>
                <button
                  type="button"
                  onClick={() => openCreateModal('sentenca_acordao')}
                  className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-semibold px-3.5 py-2.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-[#e2c690] border border-[#b8975a]/30 cursor-pointer transition-all"
                >
                  <Award className="h-4 w-4 text-emerald-400" />
                  <span>Catalogar Sentença / Acórdão</span>
                </button>
                <button
                  type="button"
                  onClick={() => openCreateModal()}
                  className="inline-flex items-center gap-1.5 text-xs sm:text-sm font-bold px-4 py-2.5 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] shadow-md cursor-pointer transition-all"
                >
                  <Plus className="h-4 w-4" />
                  <span>Novo Modelo / Peça</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Seletor Principal: Gerador de Petições (IA) vs Acervo de Modelos & GED */}
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
          <button
            type="button"
            onClick={() => setWorkspaceMode('gerador')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              workspaceMode === 'gerador'
                ? 'bg-[#0f172a] text-[#e2c690] shadow-md border border-[#b8975a]/40'
                : 'bg-white dark:bg-[#1a1a1a] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-[#b8975a]'
            }`}
          >
            <Sparkles className="h-4 w-4 text-[#b8975a]" />
            <span>Gerador de Petições</span>
          </button>

          <button
            type="button"
            onClick={() => setWorkspaceMode('acervo')}
            className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs sm:text-sm font-bold transition-all cursor-pointer ${
              workspaceMode === 'acervo'
                ? 'bg-[#0f172a] text-[#e2c690] shadow-md border border-[#b8975a]/40'
                : 'bg-white dark:bg-[#1a1a1a] text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-800 hover:border-[#b8975a]'
            }`}
          >
            <Library className="h-4 w-4 text-[#b8975a]" />
            <span>Acervo de Modelos &amp; GED ({kpis.total})</span>
          </button>
        </div>

        {workspaceMode === 'gerador' ? (
          <div className="space-y-5">
            <ExecucaoGeneratorPanel />
            <CumprimentoPrazoGeneratorPanel initialPrazoId={prazoIdFromUrl} />
          </div>
        ) : (
          <>
        {/* Banner se SQL ainda não foi rodado no Supabase */}
        {storageMode === 'local' && (
          <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 flex items-start gap-2.5 text-xs text-amber-900 dark:text-amber-200">
            <Database className="h-4 w-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
            <div>
              <strong>GED operando em modo local temporário.</strong> Para salvar todo o acervo e arquivos PDF/DOCX na nuvem compartilhada do escritório, execute{' '}
              <code className="px-1.5 py-0.5 rounded bg-amber-200/70 dark:bg-amber-900/60 font-mono">
                src/lib/ged_schema.sql
              </code>{' '}
              no SQL Editor do Supabase.
            </div>
          </div>
        )}

        {/* 5 KPI Cards Clicáveis */}
        <div className="grid grid-cols-2 md:grid-cols-3 xl:grid-cols-5 gap-3 sm:gap-4">
          <button
            type="button"
            onClick={() => {
              setCategoryFilter('all');
              setOnlyFavorites(false);
            }}
            className={`text-left bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-slate-800 dark:border-t-slate-400 border-x border-b shadow-sm transition-all cursor-pointer hover:shadow-md hover:-translate-y-0.5 ${
              categoryFilter === 'all' && !onlyFavorites
                ? 'border-slate-700 ring-2 ring-slate-800/30'
                : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Total no Acervo
            </span>
            <span className="block text-2xl sm:text-3xl font-bold text-slate-900 dark:text-white mt-1">
              {kpis.total}
            </span>
            <span className="text-[11px] text-slate-400">documentos governados</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setOnlyFavorites(false);
              setCategoryFilter((prev) => (prev === 'peca' ? 'all' : 'peca'));
            }}
            className={`text-left bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-blue-500 border-x border-b shadow-sm transition-all cursor-pointer hover:shadow-md hover:-translate-y-0.5 ${
              categoryFilter === 'peca'
                ? 'border-blue-400 ring-2 ring-blue-500/35 bg-blue-50/40 dark:bg-blue-950/20'
                : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Modelos de Peças
            </span>
            <span className="block text-2xl sm:text-3xl font-bold text-blue-600 dark:text-blue-400 mt-1">
              {kpis.pecas}
            </span>
            <span className="text-[11px] text-slate-400">iniciais, recursos e defesas</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setOnlyFavorites(false);
              setCategoryFilter((prev) => (prev === 'sentenca_acordao' ? 'all' : 'sentenca_acordao'));
            }}
            className={`text-left bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-emerald-500 border-x border-b shadow-sm transition-all cursor-pointer hover:shadow-md hover:-translate-y-0.5 ${
              categoryFilter === 'sentenca_acordao'
                ? 'border-emerald-400 ring-2 ring-emerald-500/35 bg-emerald-50/40 dark:bg-emerald-950/20'
                : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Sentenças &amp; Acórdãos
            </span>
            <span className="block text-2xl sm:text-3xl font-bold text-emerald-600 dark:text-emerald-400 mt-1">
              {kpis.precedentes}
            </span>
            <span className="text-[11px] text-slate-400">precedentes favoráveis</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setOnlyFavorites(false);
              setCategoryFilter((prev) =>
                prev === 'contrato_procuracao' ? 'all' : 'contrato_procuracao'
              );
            }}
            className={`text-left bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-[#b8975a] border-x border-b shadow-sm transition-all cursor-pointer hover:shadow-md hover:-translate-y-0.5 ${
              categoryFilter === 'contrato_procuracao'
                ? 'border-[#b8975a] ring-2 ring-[#b8975a]/40 bg-amber-50/40 dark:bg-amber-950/20'
                : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Contratos &amp; Proc.
            </span>
            <span className="block text-2xl sm:text-3xl font-bold text-[#8c6b39] dark:text-[#e2c690] mt-1">
              {kpis.contratos}
            </span>
            <span className="text-[11px] text-slate-400">templates oficiais</span>
          </button>

          <button
            type="button"
            onClick={() => setOnlyFavorites((v) => !v)}
            className={`col-span-2 md:col-span-1 text-left bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border-t-4 border-t-amber-400 border-x border-b shadow-sm transition-all cursor-pointer hover:shadow-md hover:-translate-y-0.5 ${
              onlyFavorites
                ? 'border-amber-400 ring-2 ring-amber-400/45 bg-amber-50/50 dark:bg-amber-950/20'
                : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Favoritos ⭐
            </span>
            <span className="block text-2xl sm:text-3xl font-bold text-amber-500 mt-1">
              {kpis.favoritos}
            </span>
            <span className="text-[11px] text-slate-400">acesso rápido da equipe</span>
          </button>
        </div>

        {/* Barra de Categorias + Filtros */}
        <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-sm space-y-3">
          {/* Pills de Categoria */}
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-all cursor-pointer ${
                categoryFilter === 'all'
                  ? 'bg-[#111111] text-[#e2c690] border border-[#b8975a]/50'
                  : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              Todos ({docs.length})
            </button>
            {GED_CATEGORIES.map((cat) => {
              const count = docs.filter((d) => d.categoria === cat.id).length;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => setCategoryFilter(cat.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer ${
                    categoryFilter === cat.id
                      ? 'bg-[#b8975a] text-[#111111] font-bold shadow-xs'
                      : 'bg-slate-100 dark:bg-slate-900 text-slate-600 dark:text-slate-400 hover:text-slate-900'
                  }`}
                >
                  {cat.label} ({count})
                </button>
              );
            })}
          </div>

          {/* Busca + Área + Status */}
          <div className="grid grid-cols-1 md:grid-cols-4 gap-2.5">
            <div className="relative md:col-span-2">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Buscar por título, tese, tag (#justica-gratuita), tribunal, relator ou processo..."
                className="w-full pl-8 pr-8 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => setSearchTerm('')}
                  className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-700 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <select
              value={areaFilter}
              onChange={(e) => setAreaFilter(e.target.value)}
              className="px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
            >
              <option value="all">Área do Direito: Todas</option>
              {GED_AREAS.map((area) => (
                <option key={area} value={area}>
                  {area}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as 'all' | GedGovernanceStatus)}
              className="px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
            >
              <option value="all">Governança: Todos os status</option>
              <option value="aprovado">Oficial T&amp;S (Aprovado)</option>
              <option value="revisao">Em Revisão</option>
              <option value="arquivado">Arquivado</option>
            </select>
          </div>
        </div>

        {/* Banner Destaque na aba Governança & Manuais: Download direto do Template 2027 (.docx) */}
        {(categoryFilter === 'governanca' || categoryFilter === 'all') && (
          <div className="p-4 rounded-xl bg-gradient-to-r from-[#111111] via-[#1b1b1b] to-[#111111] border border-[#b8975a]/40 shadow-md flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-start gap-3 min-w-0">
              <div className="h-10 w-10 rounded-xl bg-[#b8975a]/15 border border-[#b8975a]/40 flex items-center justify-center shrink-0">
                <FileText className="h-5 w-5 text-[#e2c690]" />
              </div>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-serif font-bold text-white">
                    Papel Timbrado Oficial — TORRES &amp; SILVA TEMPLATE 2027 (.docx)
                  </span>
                  <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                    Ativo no Auto-Preenchimento
                  </span>
                </div>
                <p className="text-xs text-slate-300 mt-0.5">
                  Logo no cabeçalho, marca d&apos;água (Águia/Leão/Lobo), rodapé mármore/dourado e assinaturas lado a lado — aplicado automaticamente ao baixar qualquer peça em <strong>.docx</strong> no GED.
                </p>
              </div>
            </div>

            <a
              href="/templates/TORRES_SILVA_TEMPLATE_2027.docx"
              download="TORRES & SILVA - TEMPLATE - 2027.docx"
              className="inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold text-xs shadow-sm shrink-0 transition-all"
            >
              <Download className="h-4 w-4" />
              <span>Baixar Template 2027 (.docx)</span>
            </a>
          </div>
        )}

        {/* Grid de Documentos */}
        {loading ? (
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-12 border border-slate-200 dark:border-slate-800 text-center text-sm text-slate-500">
            Carregando acervo do GED Jurídico...
          </div>
        ) : filteredDocs.length === 0 ? (
          <div className="bg-white dark:bg-[#1a1a1a] rounded-xl p-12 border border-dashed border-slate-300 dark:border-slate-700 text-center space-y-2">
            <BookOpen className="h-8 w-8 text-slate-300 dark:text-slate-600 mx-auto" />
            <p className="text-sm font-semibold text-slate-700 dark:text-slate-300">
              Nenhum modelo ou documento encontrado para os filtros selecionados.
            </p>
            <button
              type="button"
              onClick={() => openCreateModal()}
              className="mt-2 inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold text-xs cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              Cadastrar Primeiro Item Nesta Categoria
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {filteredDocs.map((doc) => {
              const catMeta = getCategoryMeta(doc.categoria);
              const stMeta = STATUS_BADGES[doc.status_governanca] || STATUS_BADGES.aprovado;

              return (
                <article
                  key={doc.id}
                  className="relative overflow-hidden bg-white dark:bg-[#1a1a1a] rounded-xl border border-slate-200 dark:border-slate-800 shadow-sm hover:shadow-md transition-all flex flex-col justify-between"
                >
                  <div className={`absolute left-0 top-0 bottom-0 w-1.5 ${catMeta.barClass}`} />

                  <div className="p-4 sm:p-5 pl-5 sm:pl-6 space-y-3">
                    {/* Linha de Badges + Favorito */}
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${catMeta.badgeClass}`}>
                          {catMeta.shortLabel}
                        </span>
                        {doc.subtipo && (
                          <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {doc.subtipo}
                          </span>
                        )}
                        <span className="text-[10px] font-semibold px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                          {doc.area}
                        </span>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${stMeta.cls}`}>
                          {stMeta.label}
                        </span>
                        <span className="text-[10px] font-mono font-bold text-slate-400 px-1">
                          {doc.versao}
                        </span>
                      </div>

                      <button
                        type="button"
                        onClick={() => handleToggleFavorite(doc)}
                        title={doc.favorito ? 'Remover dos favoritos' : 'Favoritar'}
                        className={`p-1 rounded-lg transition-colors cursor-pointer shrink-0 ${
                          doc.favorito
                            ? 'text-amber-500 hover:bg-amber-500/10'
                            : 'text-slate-300 hover:text-amber-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                      >
                        <Star className={`h-4 w-4 ${doc.favorito ? 'fill-amber-400' : ''}`} />
                      </button>
                    </div>

                    {/* Título e Resumo */}
                    <div>
                      <h3 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
                        {doc.titulo}
                      </h3>
                      {doc.resumo && (
                        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1 line-clamp-2">
                          {doc.resumo}
                        </p>
                      )}
                    </div>

                    {/* Metadados extras de Precedente (Sentença / Acórdão) */}
                    {doc.categoria === 'sentenca_acordao' &&
                      (doc.tribunal || doc.relator_juiz || doc.numero_processo_ref || doc.resultado) && (
                        <div className="p-2.5 rounded-lg bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200/70 dark:border-emerald-900/40 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-emerald-900 dark:text-emerald-200">
                          {doc.tribunal && (
                            <span>
                              <strong>Tribunal:</strong> {doc.tribunal}
                            </span>
                          )}
                          {doc.resultado && (
                            <span className="px-1.5 py-0.5 rounded bg-emerald-600 text-white font-bold text-[10px]">
                              {doc.resultado}
                            </span>
                          )}
                          {doc.relator_juiz && (
                            <span>
                              <strong>Juiz/Rel.:</strong> {doc.relator_juiz}
                            </span>
                          )}
                          {doc.numero_processo_ref && (
                            <span className="font-mono">{doc.numero_processo_ref}</span>
                          )}
                        </div>
                      )}

                    {/* Preview curto de texto ou anexo */}
                    {doc.arquivo_nome && (
                      <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700">
                        <Paperclip className="h-3.5 w-3.5 text-[#b8975a]" />
                        <span className="truncate max-w-[260px]">{doc.arquivo_nome}</span>
                        {doc.arquivo_tamanho_kb && (
                          <span className="text-[10px] text-slate-400">({doc.arquivo_tamanho_kb} KB)</span>
                        )}
                      </div>
                    )}

                    {/* Tags */}
                    {doc.tags && doc.tags.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1">
                        {doc.tags.map((tag) => (
                          <button
                            key={tag}
                            type="button"
                            onClick={() => setSearchTerm(tag)}
                            className="text-[10px] font-medium px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800/80 text-slate-500 dark:text-slate-400 hover:bg-[#b8975a]/15 hover:text-[#8c6b39] cursor-pointer transition-colors"
                          >
                            #{tag}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  {/* Rodapé do Card com Ações */}
                  <div className="px-4 sm:px-5 pl-5 sm:pl-6 py-3 bg-slate-50/80 dark:bg-slate-900/40 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[10px] text-slate-400">
                      {doc.autor_nome} • usado {doc.vezes_usado || 0}x
                    </span>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {/assessoria\s+jur[ií]dica\s+empresarial/i.test(doc.titulo || '') && (
                        <Link
                          href="/dashboard/advogado/documentos?template=assessoria_pj"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#0f172a] hover:bg-slate-800 text-[#e2c690] font-bold text-xs shadow-2xs transition-colors"
                        >
                          <ExternalLink className="h-3.5 w-3.5" />
                          <span>Planos T&amp;S</span>
                        </Link>
                      )}
                      <button
                        type="button"
                        onClick={() => openUseDrawer(doc)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold text-xs shadow-2xs cursor-pointer transition-colors"
                      >
                        {doc.conteudo_texto ? (
                          <>
                            <Sparkles className="h-3.5 w-3.5" />
                            <span>Usar / Preencher</span>
                          </>
                        ) : (
                          <>
                            <Eye className="h-3.5 w-3.5" />
                            <span>Abrir Arquivo</span>
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditModal(doc, false)}
                        title="Editar documento"
                        className="p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-[#b8975a] cursor-pointer"
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => openEditModal(doc, true)}
                        title="Criar nova versão (clonar)"
                        className="p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-blue-500 cursor-pointer"
                      >
                        <CopyPlus className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteDoc(doc)}
                        title="Excluir do GED"
                        className="p-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
          </>
        )}

        {/* Modal: Criar / Editar Item no GED */}
        {showEditorModal && (
          <div className="fixed inset-0 bg-black/60 backdrop-blur-xs z-50 flex items-center justify-center p-4">
            <div className="bg-white dark:bg-[#1a1a1a] rounded-2xl max-w-3xl w-full border border-slate-200 dark:border-slate-800 shadow-2xl p-6 relative max-h-[92vh] overflow-y-auto">
              <button
                type="button"
                onClick={() => setShowEditorModal(false)}
                className="absolute top-4 right-4 text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>

              <h3 className="text-xl font-serif font-bold text-slate-900 dark:text-white mb-1">
                {editingDoc ? 'Editar Documento do GED' : 'Novo Documento no Banco de Peças (GED)'}
              </h3>
              <p className="text-xs text-slate-500 mb-4">
                Você pode subir um arquivo (PDF/Word), salvar um modelo editável com variáveis automáticas, ou ambos!
              </p>

              <form onSubmit={handleSaveDoc} className="space-y-4">
                {/* Título */}
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Título do Modelo / Documento *
                  </label>
                  <input
                    type="text"
                    required
                    value={fTitulo}
                    onChange={(e) => setFTitulo(e.target.value)}
                    placeholder="Ex: Contestação — Direito do Consumidor (Negativação Indevida)"
                    className="w-full px-3 py-2 text-sm font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>

                {/* Categoria, Subtipo, Área */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                      Categoria *
                    </label>
                    <select
                      value={fCategoria}
                      onChange={(e) => {
                        const nextCat = e.target.value as GedCategory;
                        setFCategoria(nextCat);
                        setFSubtipo(GED_SUBTYPES_BY_CATEGORY[nextCat][0] || '');
                      }}
                      className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    >
                      {GED_CATEGORIES.map((cat) => (
                        <option key={cat.id} value={cat.id}>
                          {cat.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                      Subtipo / Espécie
                    </label>
                    <input
                      list="ged-subtypes-list"
                      type="text"
                      value={fSubtipo}
                      onChange={(e) => setFSubtipo(e.target.value)}
                      placeholder="Ex: Recurso Inominado"
                      className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                    <datalist id="ged-subtypes-list">
                      {(GED_SUBTYPES_BY_CATEGORY[fCategoria] || []).map((s) => (
                        <option key={s} value={s} />
                      ))}
                    </datalist>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                      Área do Direito
                    </label>
                    <select
                      value={fArea}
                      onChange={(e) => setFArea(e.target.value)}
                      className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    >
                      {GED_AREAS.map((area) => (
                        <option key={area} value={area}>
                          {area}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                {/* Governança: Status, Versão, Tags, Favorito */}
                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                      Governança
                    </label>
                    <select
                      value={fStatus}
                      onChange={(e) => setFStatus(e.target.value as GedGovernanceStatus)}
                      className="w-full px-3 py-2 text-xs font-semibold rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    >
                      <option value="aprovado">Oficial T&amp;S (Aprovado)</option>
                      <option value="revisao">Em Revisão</option>
                      <option value="arquivado">Arquivado</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                      Versão
                    </label>
                    <input
                      type="text"
                      value={fVersao}
                      onChange={(e) => setFVersao(e.target.value)}
                      placeholder="v1.0"
                      className="w-full px-3 py-2 text-xs font-mono rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                      Tags (separadas por vírgula)
                    </label>
                    <input
                      type="text"
                      value={fTagsText}
                      onChange={(e) => setFTagsText(e.target.value)}
                      placeholder="ex: tjsp, dano-moral, jec, justica-gratuita"
                      className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                    />
                  </div>
                </div>

                {/* Metadados extras quando for Sentença / Acórdão */}
                {fCategoria === 'sentenca_acordao' && (
                  <div className="p-3.5 rounded-xl bg-emerald-50/60 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50 space-y-3">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-800 dark:text-emerald-300">
                      <Award className="h-4 w-4" />
                      <span>Ficha do Precedente Favorável (para citar em futuras peças)</span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                      <input
                        type="text"
                        value={fTribunal}
                        onChange={(e) => setFTribunal(e.target.value)}
                        placeholder="Tribunal (ex: TJSP / TRT2 / TRF3)"
                        className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900"
                      />
                      <input
                        type="text"
                        value={fRelator}
                        onChange={(e) => setFRelator(e.target.value)}
                        placeholder="Juiz / Desembargador Relator"
                        className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900"
                      />
                      <input
                        type="text"
                        value={fResultado}
                        onChange={(e) => setFResultado(e.target.value)}
                        placeholder="Resultado (ex: Procedente / Provido)"
                        className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900"
                      />
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                      <input
                        type="text"
                        value={fProcRef}
                        onChange={(e) => setFProcRef(e.target.value)}
                        placeholder="Nº CNJ do processo de origem"
                        className="px-3 py-2 text-xs font-mono rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900"
                      />
                      <input
                        type="date"
                        value={fDataJulg}
                        onChange={(e) => setFDataJulg(e.target.value)}
                        className="px-3 py-2 text-xs rounded-lg bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900"
                      />
                    </div>
                  </div>
                )}

                {/* Resumo */}
                <div>
                  <label className="block text-[11px] font-bold uppercase text-slate-500 mb-1">
                    Resumo / Quando utilizar
                  </label>
                  <input
                    type="text"
                    value={fResumo}
                    onChange={(e) => setFResumo(e.target.value)}
                    placeholder="Breve orientação de quando a equipe deve usar este modelo ou precedente"
                    className="w-full px-3 py-2 text-xs rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
                  />
                </div>

                {/* Upload de Arquivo (PDF / DOCX / ODT) */}
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-dashed border-slate-300 dark:border-slate-700 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center gap-1.5">
                      <Upload className="h-4 w-4 text-[#b8975a]" />
                      <span>Anexar Arquivo Original (PDF, DOCX, DOC, XLSX — opcional)</span>
                    </span>
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept=".pdf,.doc,.docx,.odt,.rtf,.txt,.xlsx,.xls"
                      className="hidden"
                      onChange={(e) => {
                        const file = e.target.files?.[0] || null;
                        setSelectedFile(file);
                        setRemoveExistingFile(false);
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 hover:border-[#b8975a] text-xs font-semibold cursor-pointer"
                    >
                      Escolher arquivo
                    </button>
                  </div>

                  {selectedFile ? (
                    <div className="flex items-center justify-between text-xs bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 px-3 py-1.5 rounded-lg">
                      <span className="truncate font-semibold">
                        Novo arquivo: {selectedFile.name} ({Math.max(1, Math.round(selectedFile.size / 1024))} KB)
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedFile(null)}
                        className="text-red-500 hover:underline font-bold ml-2 cursor-pointer"
                      >
                        Remover
                      </button>
                    </div>
                  ) : editingDoc?.arquivo_nome && !removeExistingFile ? (
                    <div className="flex items-center justify-between text-xs bg-white dark:bg-slate-800 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700">
                      <span className="truncate font-medium">Arquivo atual: {editingDoc.arquivo_nome}</span>
                      <button
                        type="button"
                        onClick={() => setRemoveExistingFile(true)}
                        className="text-red-500 hover:underline font-bold ml-2 cursor-pointer"
                      >
                        Remover anexo
                      </button>
                    </div>
                  ) : null}
                </div>

                {/* Editor de Modelo Inteligente + Variáveis */}
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <label className="text-[11px] font-bold uppercase text-slate-500">
                      Texto Editável / Ementa / Modelo Inteligente (opcional se anexar arquivo)
                    </label>
                    <label className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={fFavorito}
                        onChange={(e) => setFFavorito(e.target.checked)}
                        className="accent-[#b8975a]"
                      />
                      <span>Fixar nos Favoritos ⭐</span>
                    </label>
                  </div>

                  {/* Chips de Variáveis */}
                  <div className="flex flex-wrap items-center gap-1 p-2 rounded-lg bg-amber-50/70 dark:bg-amber-950/20 border border-[#b8975a]/30">
                    <span className="text-[10px] font-bold uppercase text-[#8c6b39] dark:text-[#e2c690] mr-1">
                      Inserir variável:
                    </span>
                    {GED_TEMPLATE_VARIABLES.map((v) => (
                      <button
                        key={v.key}
                        type="button"
                        onClick={() => insertVariableToken(v.key)}
                        title={v.label}
                        className="text-[10px] font-mono font-bold px-2 py-0.5 rounded bg-white dark:bg-[#1a1a1a] border border-[#b8975a]/40 hover:bg-[#b8975a] hover:text-[#111111] text-slate-700 dark:text-slate-200 cursor-pointer transition-colors"
                      >
                        {v.key}
                      </button>
                    ))}
                  </div>

                  <textarea
                    ref={contentTextareaRef}
                    rows={10}
                    value={fConteudo}
                    onChange={(e) => setFConteudo(e.target.value)}
                    placeholder="Cole aqui o texto da peça, tese, cláusula ou ementa. Use as variáveis acima (ex: {{CLIENTE}}, {{PROCESSO}}, {{FECHO_TS}}) para preenchimento automático!"
                    className="w-full px-3 py-2.5 text-xs font-mono leading-relaxed rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a]"
                  />
                </div>

                <div className="flex justify-end gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() => setShowEditorModal(false)}
                    className="px-4 py-2 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-semibold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={savingDoc}
                    className="px-5 py-2 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] text-xs font-bold shadow-md cursor-pointer disabled:opacity-50"
                  >
                    {savingDoc ? 'Salvando no GED...' : editingDoc ? 'Salvar Alterações' : 'Salvar no Banco de Peças'}
                  </button>
                </div>
              </form>
            </div>
          </div>
        )}

        {/* Slide-Over Drawer: Usar / Auto-Preencher / Visualizar PDF / Exportar Word */}
        {activeDoc && (
          <div className="fixed inset-0 z-50 flex justify-end bg-black/55 backdrop-blur-xs">
            <div className="absolute inset-0" onClick={() => setActiveDoc(null)} />
            <div className="relative z-10 w-full max-w-3xl bg-white dark:bg-[#151515] h-full shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col">
              {/* Header */}
              <div className="p-5 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3 bg-slate-50 dark:bg-slate-900/50">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5 mb-1">
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${getCategoryMeta(activeDoc.categoria).badgeClass}`}>
                      {getCategoryMeta(activeDoc.categoria).label}
                    </span>
                    <span className="text-[10px] font-mono font-bold text-slate-400">{activeDoc.versao}</span>
                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded ${STATUS_BADGES[activeDoc.status_governanca].cls}`}>
                      {STATUS_BADGES[activeDoc.status_governanca].label}
                    </span>
                  </div>
                  <h3 className="text-lg font-serif font-bold text-slate-900 dark:text-white leading-snug">
                    {activeDoc.titulo}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveDoc(null)}
                  className="p-1.5 rounded-lg bg-slate-200/70 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Corpo */}
              <div className="flex-1 overflow-y-auto p-5 space-y-5">
                {/* Ficha do Precedente */}
                {activeDoc.categoria === 'sentenca_acordao' &&
                  (activeDoc.tribunal || activeDoc.relator_juiz || activeDoc.numero_processo_ref) && (
                    <div className="p-4 rounded-xl bg-emerald-50/70 dark:bg-emerald-950/20 border border-emerald-200 dark:border-emerald-900/50 grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                      {activeDoc.tribunal && (
                        <div>
                          <span className="block text-[10px] uppercase font-bold text-emerald-700/70">Tribunal</span>
                          <span className="font-bold text-slate-900 dark:text-white">{activeDoc.tribunal}</span>
                        </div>
                      )}
                      {activeDoc.resultado && (
                        <div>
                          <span className="block text-[10px] uppercase font-bold text-emerald-700/70">Resultado</span>
                          <span className="font-bold text-emerald-700 dark:text-emerald-400">{activeDoc.resultado}</span>
                        </div>
                      )}
                      {activeDoc.relator_juiz && (
                        <div>
                          <span className="block text-[10px] uppercase font-bold text-emerald-700/70">Juiz / Relator</span>
                          <span className="font-semibold text-slate-800 dark:text-slate-200">{activeDoc.relator_juiz}</span>
                        </div>
                      )}
                      {activeDoc.numero_processo_ref && (
                        <div className="col-span-2">
                          <span className="block text-[10px] uppercase font-bold text-emerald-700/70">Processo de Referência</span>
                          <span className="font-mono font-bold text-slate-900 dark:text-white">{activeDoc.numero_processo_ref}</span>
                        </div>
                      )}
                    </div>
                  )}

                {/* Anexo PDF / DOCX */}
                {activeDoc.arquivo_nome && (
                  <div className="p-4 rounded-xl bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-800 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <FileText className="h-5 w-5 text-[#b8975a] shrink-0" />
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                            {activeDoc.arquivo_nome}
                          </p>
                          <p className="text-[10px] text-slate-400">
                            {activeDoc.arquivo_tamanho_kb ? `${activeDoc.arquivo_tamanho_kb} KB` : 'Arquivo anexado'}
                          </p>
                        </div>
                      </div>

                      {loadingFileUrl ? (
                        <span className="text-xs text-slate-400">Gerando link seguro...</span>
                      ) : signedFileUrl ? (
                        <div className="flex items-center gap-2">
                          <a
                            href={signedFileUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => incrementUsage(activeDoc)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 text-[#e2c690] text-xs font-bold"
                          >
                            <ExternalLink className="h-3.5 w-3.5" />
                            <span>Abrir / Baixar</span>
                          </a>
                        </div>
                      ) : (
                        <span className="text-[11px] text-amber-600">
                          Salve no Supabase Storage para visualização direta.
                        </span>
                      )}
                    </div>

                    {signedFileUrl &&
                      (activeDoc.arquivo_mime?.includes('pdf') ||
                        activeDoc.arquivo_nome.toLowerCase().endsWith('.pdf')) && (
                        <iframe
                          src={signedFileUrl}
                          title={activeDoc.arquivo_nome}
                          className="w-full h-96 rounded-lg border border-slate-200 dark:border-slate-800 bg-white"
                        />
                      )}
                  </div>
                )}

                {/* Motor de Auto-Preenchimento pela Carteira T&S */}
                {activeDoc.conteudo_texto && (
                  <div className="space-y-3">
                    <div className="p-3.5 rounded-xl bg-amber-50/70 dark:bg-amber-950/20 border border-[#b8975a]/40 space-y-2.5">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-[#8c6b39] dark:text-[#e2c690]">
                        <Scale className="h-4 w-4" />
                        <span>Preencher Variáveis Automaticamente pela Carteira Torres &amp; Silva</span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                            Vincular Processo Ativo
                          </label>
                          <select
                            value={selectedLawsuitId}
                            onChange={(e) => handleSelectLawsuitInDrawer(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                          >
                            <option value="">Selecionar processo...</option>
                            {lawsuits.map((ls) => (
                              <option key={ls.id} value={ls.id}>
                                {ls.client_name} — {ls.process_number}
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">
                            Ou Selecionar Apenas Cliente
                          </label>
                          <select
                            value={selectedClientId}
                            onChange={(e) => handleSelectClientInDrawer(e.target.value)}
                            className="w-full px-2.5 py-2 text-xs rounded-lg bg-white dark:bg-[#1a1a1a] border border-slate-200 dark:border-slate-700"
                          >
                            <option value="">Selecionar cliente...</option>
                            {clients.map((c) => (
                              <option key={c.id} value={c.id}>
                                {c.client_name}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                    </div>

                    {/* Preview Editável */}
                    <div>
                      <div className="flex items-center justify-between mb-1.5">
                        <span className="text-[11px] font-bold uppercase text-slate-500">
                          Texto Pronto (você pode fazer ajustes finais aqui antes de copiar ou baixar)
                        </span>
                        <ShieldCheck className="h-4 w-4 text-emerald-500" />
                      </div>
                      <textarea
                        rows={16}
                        value={customRenderedText}
                        onChange={(e) => setCustomRenderedText(e.target.value)}
                        className="w-full p-4 text-xs sm:text-sm font-serif leading-relaxed rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 outline-none focus:border-[#b8975a] text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                )}
              </div>

              {/* Barra de Ações do Drawer */}
              {activeDoc.conteudo_texto && (
                <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={handleCopyRendered}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#111111] hover:bg-slate-800 text-[#e2c690] font-bold text-xs cursor-pointer"
                  >
                    {copiedId === activeDoc.id ? (
                      <>
                        <Check className="h-4 w-4 text-emerald-400" />
                        <span>Copiado!</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-4 w-4" />
                        <span>Copiar Texto Pronto</span>
                      </>
                    )}
                  </button>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleDownloadWord}
                      disabled={exportingDocx}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs cursor-pointer disabled:opacity-60"
                    >
                      <Download className="h-4 w-4" />
                      <span>
                        {exportingDocx
                          ? 'Gerando .docx timbrado...'
                          : 'Baixar Word (.docx Timbrado T&S)'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={handlePrintPdf}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#b8975a] hover:bg-[#e2c690] text-[#111111] font-bold text-xs cursor-pointer"
                    >
                      <Printer className="h-4 w-4" />
                      <span>Imprimir / PDF A4</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </main>

      {/* Documento Timbrado A4 Oficial (dinâmico pelas Configurações do Escritório) */}
      {activeDoc && customRenderedText && (
        <div className="print-only-document hidden relative min-h-[29.7cm] flex flex-col justify-between bg-white text-black font-serif overflow-hidden">
          {/* Marca d'água oficial */}
          <img
            src={officeCfg.watermark_image_url || '/timbrado-watermark.png'}
            alt=""
            className="pointer-events-none select-none fixed left-1/2 top-[58%] -translate-x-1/2 -translate-y-1/2 w-[11.5cm] opacity-90 z-0"
          />

          {/* Cabeçalho Oficial */}
          <div className="relative z-10 px-8 pt-4">
            <img
              src={officeCfg.header_image_url || '/timbrado-header.png'}
              alt={officeCfg.office_name || 'Torres & Silva Advogados Associados'}
              className="w-full h-auto block"
            />
          </div>

          {/* Corpo da Petição */}
          <div className="relative z-10 flex-1 px-14 py-6">
            <div className="whitespace-pre-wrap text-[11.5pt] leading-[1.6] text-justify">
              {customRenderedText.replace(
                /\n*\s*Termos\s+em\s+que\s*,[\s\S]*?(?:WASHINGTON\s+TORRES|M[ÁA]RCIO\s+SILVA)[\s\S]*$/i,
                ''
              )}
            </div>

            {/* Fecho Oficial Lado a Lado */}
            <div className="mt-10 text-center space-y-1.5 text-[11.5pt]">
              <p>Termos em que,</p>
              <p>Pede deferimento.</p>
              <p>
                {officeCfg.petition_city_uf || 'Osasco/SP'},{' '}
                {new Date().toLocaleDateString('pt-BR', {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                })}
                .
              </p>
            </div>

            <div className="mt-10 grid grid-cols-2 gap-8 text-center">
              {(officeCfg.partners && officeCfg.partners.length > 0
                ? officeCfg.partners
                : [
                    { id: '1', name: 'WASHINGTON TORRES', oab: 'OAB/SP nº 432.030' },
                    { id: '2', name: 'MÁRCIO SILVA', oab: 'OAB/SP nº 385.787' },
                  ]
              ).map((partner) => (
                <div key={partner.id}>
                  <p className="font-bold text-[11pt] uppercase">{partner.name}</p>
                  <p className="text-[9.5pt] text-slate-700">{partner.oab}</p>
                </div>
              ))}
            </div>
          </div>

          {/* Rodapé Oficial */}
          <div className="relative z-10 w-full mt-6">
            <img
              src={officeCfg.footer_image_url || '/timbrado-footer.png'}
              alt={`${officeCfg.office_name || 'Torres & Silva'} — Contatos`}
              className="w-full h-auto block"
            />
          </div>
        </div>
      )}
    </>
  );
}
