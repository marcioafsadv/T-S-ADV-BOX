import { Suspense, type ReactNode } from 'react';
import LawyerShell from '@/components/advogado/LawyerShell';

export default function AdvogadoDashboardLayout({ children }: { children: ReactNode }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-50 dark:bg-[#070c14] flex items-center justify-center text-sm text-slate-500">
          Carregando painel Torres & Silva...
        </div>
      }
    >
      <LawyerShell>{children}</LawyerShell>
    </Suspense>
  );
}
