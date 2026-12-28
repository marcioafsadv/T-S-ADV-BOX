'use client';

import { useState, useEffect } from 'react';
import { Scale, Shield, Landmark, Briefcase, Calculator } from 'lucide-react';
import CalculadoraAtualizacao from '@/components/advogado/CalculadoraAtualizacao';
import CalculadoraPenal from '@/components/advogado/CalculadoraPenal';
import CalculadoraBancaria from '@/components/advogado/CalculadoraBancaria';
import CalculadoraTrabalhista from '@/components/advogado/CalculadoraTrabalhista';

type CalculatorArea = 'civel' | 'penal' | 'bancaria' | 'trabalhista';

const CALCULATOR_MODULES: Array<{
  id: CalculatorArea;
  title: string;
  subtitle: string;
  badge: string;
  icon: typeof Scale;
  accentActive: string;
}> = [
  {
    id: 'civel',
    title: 'Calculadora Cível',
    subtitle: 'Atualização BCB, juros, art. 523 CPC e repasse',
    badge: 'BCB / CPC',
    icon: Scale,
    accentActive: 'border-[#b8975a] bg-[#b8975a]/10 ring-1 ring-[#b8975a]',
  },
  {
    id: 'penal',
    title: 'Calculadora Penal',
    subtitle: 'Dosimetria trifásica, detração, remição e progressão',
    badge: 'CP / LEP',
    icon: Shield,
    accentActive: 'border-rose-500 bg-rose-500/10 ring-1 ring-rose-500/60',
  },
  {
    id: 'bancaria',
    title: 'Calculadora Bancária',
    subtitle: 'Veículos, imobiliário SAC/Price e juros abusivos BACEN',
    badge: 'BACEN / CDC',
    icon: Landmark,
    accentActive: 'border-sky-500 bg-sky-500/10 ring-1 ring-sky-500/60',
  },
  {
    id: 'trabalhista',
    title: 'Calculadora Trabalhista',
    subtitle: 'Rescisão CLT, horas extras, reflexos e valor da causa',
    badge: 'CLT',
    icon: Briefcase,
    accentActive: 'border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500/60',
  },
];

export default function CalculadoraJuridicaHub() {
  const [activeArea, setActiveArea] = useState<CalculatorArea>('civel');

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => {
      if (!active) return;
      try {
        if (sessionStorage.getItem('ts_advbox_clt_pending_open_calc_v1')) {
          setActiveArea('trabalhista');
        }
      } catch {
        // ignora
      }
    });
    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="flex-grow p-4 sm:p-6 space-y-5 overflow-y-auto">
      {/* Cabeçalho do Hub */}
      <div className="no-print space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-[#b8975a]/15 text-[#8c6b39] dark:text-[#e2c690] border border-[#b8975a]/30">
                <Calculator className="h-3 w-3" />
                Central de Cálculos Jurídicos
              </span>
            </div>
            <h1 className="text-2xl font-serif font-bold text-slate-900 dark:text-white mt-1">
              Calculadora Jurídica Multi-Áreas
            </h1>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400">
              Escolha o módulo especializado por área do Direito — com séries oficiais do Banco Central, memória detalhada e exportação pronta para petição.
            </p>
          </div>
        </div>

        {/* Seletor visual das 4 áreas */}
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {CALCULATOR_MODULES.map((mod) => {
            const Icon = mod.icon;
            const active = activeArea === mod.id;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => setActiveArea(mod.id)}
                className={`p-3.5 rounded-2xl border text-left transition-all cursor-pointer ${
                  active
                    ? mod.accentActive
                    : 'bg-white dark:bg-[#1a1a1a] border-slate-200 dark:border-slate-800 hover:border-[#b8975a]/50 shadow-xs'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div
                    className={`h-8 w-8 rounded-xl flex items-center justify-center ${
                      active
                        ? 'bg-slate-900 dark:bg-white/15 text-[#e2c690]'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    <Icon className="h-4 w-4" />
                  </div>
                  <span className="text-[9px] font-bold uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300">
                    {mod.badge}
                  </span>
                </div>
                <span className="block text-sm font-bold text-slate-900 dark:text-white mt-2.5">
                  {mod.title}
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                  {mod.subtitle}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Módulo Ativo */}
      <div>
        {activeArea === 'civel' && <CalculadoraAtualizacao embedded />}
        {activeArea === 'penal' && <CalculadoraPenal />}
        {activeArea === 'bancaria' && <CalculadoraBancaria />}
        {activeArea === 'trabalhista' && <CalculadoraTrabalhista />}
      </div>
    </main>
  );
}
