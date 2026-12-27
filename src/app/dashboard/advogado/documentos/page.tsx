import { Suspense } from 'react';
import DocumentGenerator from '@/components/advogado/DocumentGenerator';

export default function DocumentosPage() {
  return (
    <Suspense
      fallback={
        <div className="p-8 text-center text-sm text-slate-500">
          Carregando gerador de documentos...
        </div>
      }
    >
      <DocumentGenerator />
    </Suspense>
  );
}
