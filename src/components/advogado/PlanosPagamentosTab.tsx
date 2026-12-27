'use client';

import { useState } from 'react';
import {
  CreditCard,
  Crown,
  Check,
  Sparkles,
  Users,
  Scale,
  Library,
  ShieldCheck,
  Building2,
} from 'lucide-react';
import type { OfficeUsageStats } from '@/components/advogado/UsuariosSegurancaTab';

const SAAS_TIERS = [
  {
    id: 'solo',
    name: 'Essencial Solo',
    tagline: 'Ideal para advogado autônomo iniciando a gestão digital',
    monthly: 149,
    yearly: 119,
    features: [
      'Até 2 usuários (1 Advogado + 1 Estagiário)',
      '1 OAB monitorada no Recorte Digital (DJEN)',
      'Até 80 processos ativos + Portal do Cliente',
      'Prazos & Audiências com dias úteis CPC',
      'Gerador de Contrato, Procuração e Hipossuficiência',
    ],
  },
  {
    id: 'pro',
    name: 'Escritório Pro',
    tagline: 'O pacote completo de operação jurídica + comercial',
    monthly: 349,
    yearly: 279,
    highlighted: true,
    features: [
      'Até 8 usuários com gestão de equipe e auditoria',
      'Até 5 OABs monitoradas no Recorte Digital (DJEN)',
      'Processos ilimitados + Busca dupla DataJud + eproc',
      'GED Jurídico + Exportação .docx no Papel Timbrado',
      'CRM de Leads, Honorários, Pasta do Cliente e Calculadora BCB',
    ],
  },
  {
    id: 'enterprise',
    name: 'Banca Enterprise',
    tagline: 'White-Label completo para bancas estruturadas',
    monthly: 699,
    yearly: 559,
    features: [
      'Usuários e OABs ilimitados + controle granular (RBAC)',
      'Domínio próprio + White-Label 100% personalizado',
      'Storage expandido para GED e Pastas de Clientes',
      'Tráfego Pago, Editor de Reels e Relatórios Executivos',
      'Implantação guiada e suporte prioritário via WhatsApp',
    ],
  },
];

export default function PlanosPagamentosTab({ usage }: { usage: OfficeUsageStats | null }) {
  const [billingCycle, setBillingCycle] = useState<'monthly' | 'yearly'>('yearly');

  return (
    <div className="space-y-6">
      {/* Card da Licença Atual (Fundador Torres & Silva) */}
      <section className="rounded-2xl bg-gradient-to-r from-[#111111] via-[#1b1b1b] to-[#111111] border border-[#b8975a]/45 p-6 text-white shadow-lg space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-[#b8975a] text-[#111111]">
                <Crown className="h-3 w-3" /> Licença Fundadora
              </span>
              <span className="text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                Ativa • Uso Interno Sem Custo
              </span>
            </div>
            <h2 className="text-xl font-serif font-bold text-white">
              Torres &amp; Silva Advogados Associados — Plano Enterprise Ilimitado
            </h2>
            <p className="text-xs text-slate-300">
              Todos os módulos desbloqueados (Recorte Digital DJEN, DataJud/eproc, GED .docx Timbrado, CRM, Honorários e Marketing).
            </p>
          </div>

          <div className="text-left md:text-right shrink-0">
            <span className="block text-[10px] uppercase tracking-wider text-[#e2c690] font-bold">
              Gateway Comercial (Futuro SaaS)
            </span>
            <span className="text-xs text-slate-300 block mt-0.5">
              Preparado para <strong>Asaas</strong> (PIX/Boleto/Cartão) ou <strong>Stripe</strong>
            </span>
          </div>
        </div>

        {/* Medidores reais de uso do escritório */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-2 border-t border-white/10">
          <div className="p-3 rounded-xl bg-white/5 border border-white/10">
            <span className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
              <Users className="h-3 w-3 text-[#b8975a]" /> Usuários Ativos
            </span>
            <span className="block text-2xl font-bold text-white mt-1">
              {usage ? usage.activeUsers : '—'}
            </span>
            <span className="text-[10px] text-slate-400">limite: ilimitado</span>
          </div>

          <div className="p-3 rounded-xl bg-white/5 border border-white/10">
            <span className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
              <Scale className="h-3 w-3 text-[#b8975a]" /> Processos Ativos
            </span>
            <span className="block text-2xl font-bold text-white mt-1">
              {usage ? usage.lawsuits : '—'}
            </span>
            <span className="text-[10px] text-slate-400">limite: ilimitado</span>
          </div>

          <div className="p-3 rounded-xl bg-white/5 border border-white/10">
            <span className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
              <Building2 className="h-3 w-3 text-[#b8975a]" /> Clientes na Base
            </span>
            <span className="block text-2xl font-bold text-white mt-1">
              {usage ? usage.clients : '—'}
            </span>
            <span className="text-[10px] text-slate-400">limite: ilimitado</span>
          </div>

          <div className="p-3 rounded-xl bg-white/5 border border-white/10">
            <span className="text-[10px] uppercase font-bold text-slate-400 flex items-center gap-1">
              <Library className="h-3 w-3 text-[#b8975a]" /> Documentos no GED
            </span>
            <span className="block text-2xl font-bold text-white mt-1">
              {usage ? usage.gedDocuments : '—'}
            </span>
            <span className="text-[10px] text-slate-400">acervo em nuvem</span>
          </div>
        </div>
      </section>

      {/* Estrutura Pronta dos Planos Comerciais para Venda Futura */}
      <section className="bg-white dark:bg-[#1a1a1a] rounded-2xl p-5 sm:p-6 border border-slate-200 dark:border-slate-800 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <CreditCard className="h-4 w-4 text-[#b8975a]" />
              <h3 className="text-base font-serif font-bold text-slate-900 dark:text-white">
                Estrutura de Planos Comerciais (Pronto para Venda SaaS)
              </h3>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Sugestão de posicionamento e precificação para quando você comercializar o sistema para outros escritórios.
            </p>
          </div>

          <div className="inline-flex bg-slate-100 dark:bg-slate-900 p-1 rounded-xl border border-slate-200 dark:border-slate-800 text-xs font-bold self-start">
            <button
              type="button"
              onClick={() => setBillingCycle('monthly')}
              className={`px-3 py-1.5 rounded-lg cursor-pointer transition-all ${
                billingCycle === 'monthly'
                  ? 'bg-[#111111] text-[#e2c690]'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Mensal
            </button>
            <button
              type="button"
              onClick={() => setBillingCycle('yearly')}
              className={`px-3 py-1.5 rounded-lg cursor-pointer transition-all ${
                billingCycle === 'yearly'
                  ? 'bg-[#b8975a] text-[#111111]'
                  : 'text-slate-500 hover:text-slate-900'
              }`}
            >
              Anual (-20%)
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {SAAS_TIERS.map((tier) => {
            const price = billingCycle === 'yearly' ? tier.yearly : tier.monthly;
            return (
              <div
                key={tier.id}
                className={`rounded-2xl p-5 border flex flex-col justify-between space-y-4 ${
                  tier.highlighted
                    ? 'border-[#b8975a] bg-amber-50/35 dark:bg-amber-950/15 ring-2 ring-[#b8975a]/30'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/40 dark:bg-slate-900/30'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-base font-bold text-slate-900 dark:text-white">
                      {tier.name}
                    </h4>
                    {tier.highlighted && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[#b8975a] text-[#111111]">
                        <Sparkles className="h-3 w-3" /> Mais vendido
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-500">{tier.tagline}</p>

                  <div className="pt-1">
                    <span className="text-3xl font-extrabold text-slate-900 dark:text-white">
                      R$ {price}
                    </span>
                    <span className="text-xs text-slate-500"> /mês</span>
                    {billingCycle === 'yearly' && (
                      <span className="block text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                        cobrado anualmente • economize 20%
                      </span>
                    )}
                  </div>

                  <ul className="space-y-2 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                    {tier.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2 text-xs text-slate-700 dark:text-slate-300">
                        <Check className="h-3.5 w-3.5 text-emerald-500 shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  disabled
                  className="w-full py-2.5 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-500 dark:text-slate-400 text-xs font-bold cursor-not-allowed"
                >
                  Checkout disponível no lançamento SaaS
                </button>
              </div>
            );
          })}
        </div>

        <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300">
          <ShieldCheck className="h-4 w-4 text-[#b8975a] shrink-0 mt-0.5" />
          <div>
            <strong>Arquitetura preparada para cobrança recorrente:</strong> quando você decidir comercializar o sistema, bastará conectar o webhook do <strong>Asaas</strong> (recomendado no Brasil por aceitar PIX recorrente, boleto e cartão com emissão automática de NF-e) ou <strong>Stripe</strong> para liberar/bloquear assinaturas automaticamente.
          </div>
        </div>
      </section>
    </div>
  );
}
