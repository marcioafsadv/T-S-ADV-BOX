import {
  formatCepDisplay,
  formatCpfCnpjDisplay,
  formatCtribNacDisplay,
  formatNbsDisplay,
  type IssuedNfseRecord,
} from './types';

function escapeHtml(raw?: string | null): string {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatMoneyBr(value: number): string {
  return Number(value || 0).toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
  });
}

function formatDateBr(iso?: string | null): string {
  if (!iso) return '—';
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleDateString('pt-BR');
}

function formatDateTimeBr(iso?: string | null): string {
  if (!iso) return '—';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(dt);
}

/**
 * Gera o HTML fiel ao layout oficial da DANFSe v2.0 (Padrão Nacional NFS-e / Gov.br)
 * pronto para impressão/PDF em folha A4.
 */
export function buildDanfseHtmlDocument(nfse: IssuedNfseRecord): string {
  const isHomolog = nfse.environment === 'homologacao';
  const portalUrl = isHomolog
    ? `https://www.producaorestrita.nfse.gov.br/ConsultaPublica/?tpc=2&chave=${encodeURIComponent(nfse.chaveAcesso)}`
    : `https://www.nfse.gov.br/ConsultaPublica/?tpc=1&chave=${encodeURIComponent(nfse.chaveAcesso)}`;

  const approxTaxValue = (nfse.amount * (nfse.pTotTribSN || 4.5)) / 100;

  return `<!DOCTYPE html>
<html lang="pt-BR">
<head>
<meta charset="UTF-8" />
<title>DANFSe nº ${escapeHtml(nfse.numeroNfse)} — ${escapeHtml(nfse.tomadorName)}</title>
<style>
  @page { size: A4; margin: 12mm; }
  * { box-sizing: border-box; }
  body {
    font-family: 'Calibri Light', Calibri, Arial, Helvetica, sans-serif;
    color: #111827;
    margin: 0;
    padding: 16px;
    background: #f1f5f9;
    font-size: 10.5px;
    line-height: 1.35;
  }
  .toolbar {
    max-width: 794px;
    margin: 0 auto 12px;
    display: flex;
    justify-content: space-between;
    align-items: center;
    gap: 8px;
  }
  .toolbar button, .toolbar a {
    font-family: inherit;
    font-size: 12px;
    font-weight: 700;
    padding: 8px 14px;
    border-radius: 8px;
    border: 1px solid #cbd5e1;
    background: #0f172a;
    color: #ffffff;
    text-decoration: none;
    cursor: pointer;
  }
  .toolbar a { background: #ffffff; color: #0f172a; }
  .sheet {
    max-width: 794px;
    margin: 0 auto;
    background: #ffffff;
    border: 1.5px solid #1e293b;
    padding: 14px 16px;
    position: relative;
  }
  .homolog-banner {
    background: #fef3c7;
    border: 1.5px dashed #d97706;
    color: #92400e;
    text-align: center;
    font-weight: 800;
    padding: 6px 10px;
    margin-bottom: 10px;
    font-size: 11px;
    letter-spacing: 0.4px;
  }
  .header {
    display: grid;
    grid-template-columns: 150px 1fr 165px;
    align-items: center;
    border-bottom: 1.5px solid #1e293b;
    padding-bottom: 8px;
    margin-bottom: 8px;
  }
  .brand {
    font-size: 24px;
    font-weight: 900;
    letter-spacing: -0.5px;
    color: #15803d;
  }
  .brand small {
    display: block;
    font-size: 8.5px;
    font-weight: 600;
    color: #475569;
    letter-spacing: 0;
  }
  .title-box {
    text-align: center;
  }
  .title-box h1 {
    margin: 0;
    font-size: 14px;
    font-weight: 800;
  }
  .title-box p {
    margin: 2px 0 0;
    font-size: 11px;
    font-weight: 700;
  }
  .meta-right {
    text-align: right;
    font-size: 9.5px;
  }
  .section {
    border-bottom: 1px solid #94a3b8;
    padding: 6px 0;
  }
  .section-title {
    font-size: 9.5px;
    font-weight: 800;
    text-transform: uppercase;
    letter-spacing: 0.4px;
    color: #0f172a;
    margin-bottom: 4px;
  }
  .grid-4 { display: grid; grid-template-columns: repeat(4, 1fr); gap: 6px 10px; }
  .grid-3 { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px 10px; }
  .grid-2 { display: grid; grid-template-columns: repeat(2, 1fr); gap: 6px 10px; }
  .field label {
    display: block;
    font-size: 8.5px;
    font-weight: 700;
    text-transform: uppercase;
    color: #475569;
  }
  .field .val {
    font-size: 10.5px;
    color: #0f172a;
    word-break: break-word;
  }
  .mono { font-family: Consolas, 'Courier New', monospace; font-size: 10px; }
  .highlight { font-size: 12px; font-weight: 800; }
  .footer-bar {
    margin-top: 14px;
    padding-top: 8px;
    border-top: 1.5px solid #1e293b;
    display: flex;
    justify-content: space-between;
    font-size: 9px;
    color: #475569;
  }
  @media print {
    body { background: #ffffff; padding: 0; }
    .toolbar { display: none; }
    .sheet { border: 1px solid #1e293b; max-width: 100%; }
  }
</style>
</head>
<body>
  <div class="toolbar">
    <a href="${escapeHtml(portalUrl)}" target="_blank" rel="noreferrer">Verificar no Portal Nacional NFS-e ↗</a>
    <button onclick="window.print()">Imprimir / Salvar PDF (DANFSe)</button>
  </div>

  <div class="sheet">
    ${
      isHomolog
        ? '<div class="homolog-banner">AMBIENTE DE HOMOLOGAÇÃO (PRODUÇÃO RESTRITA GOV.BR) — DOCUMENTO SEM VALIDADE FISCAL</div>'
        : ''
    }

    <div class="header">
      <div class="brand">
        NFSe
        <small>Nota Fiscal de Serviço Eletrônica</small>
      </div>
      <div class="title-box">
        <h1>DANFSe v2.0</h1>
        <p>Documento Auxiliar da NFS-e</p>
      </div>
      <div class="meta-right">
        <div><strong>Município:</strong> ${escapeHtml(nfse.prestadorMunicipio)} - ${escapeHtml(nfse.prestadorUf)}</div>
        <div><strong>Ambiente:</strong> ${isHomolog ? '2 (Homologação)' : '1 (Produção)'}</div>
        <div><strong>Status:</strong> ${nfse.status === 'cancelada' ? 'Cancelada' : 'NFS-e Gerada'}</div>
      </div>
    </div>

    <div class="section">
      <div class="field" style="margin-bottom:6px;">
        <label>Chave de Acesso da NFS-e</label>
        <div class="val mono"><strong>${escapeHtml(nfse.chaveAcesso)}</strong></div>
      </div>
      <div class="grid-4">
        <div class="field">
          <label>Número da NFS-e</label>
          <div class="val highlight">${escapeHtml(nfse.numeroNfse || '—')}</div>
        </div>
        <div class="field">
          <label>Competência da NFS-e</label>
          <div class="val">${formatDateBr(nfse.competenceDate)}</div>
        </div>
        <div class="field">
          <label>Data e Hora da Emissão</label>
          <div class="val">${formatDateTimeBr(nfse.issuedAt)}</div>
        </div>
        <div class="field">
          <label>DPS (Número / Série)</label>
          <div class="val">${nfse.numeroDps} / ${escapeHtml(nfse.serieDps)}</div>
        </div>
      </div>
    </div>

    <div class="section">
      <div class="section-title">Prestador / Fornecedor</div>
      <div class="grid-3">
        <div class="field">
          <label>Nome / Razão Social</label>
          <div class="val"><strong>${escapeHtml(nfse.prestadorRazaoSocial)}</strong></div>
        </div>
        <div class="field">
          <label>CNPJ</label>
          <div class="val mono">${escapeHtml(formatCpfCnpjDisplay(nfse.prestadorCnpj))}</div>
        </div>
        <div class="field">
          <label>Telefone / E-mail</label>
          <div class="val">${escapeHtml(nfse.prestadorTelefone)} · ${escapeHtml(nfse.prestadorEmail)}</div>
        </div>
        <div class="field" style="grid-column: span 2;">
          <label>Endereço</label>
          <div class="val">${escapeHtml(nfse.prestadorEndereco)}</div>
        </div>
        <div class="field">
          <label>Município / CEP</label>
          <div class="val">${escapeHtml(nfse.prestadorMunicipio)} / ${escapeHtml(nfse.prestadorUf)} — ${escapeHtml(formatCepDisplay(nfse.prestadorCep))}</div>
        </div>
        <div class="field" style="grid-column: span 3;">
          <label>Simples Nacional na Data de Competência</label>
          <div class="val">Optante — Microempresa ou Empresa de Pequeno Porte (ME/EPP) · Regime de apuração dos tributos federais e municipal pelo Simples Nacional</div>
        </div>
      </div>
    </div>

    <div class="section">
      <div class="section-title">Tomador / Adquirente</div>
      <div class="grid-3">
        <div class="field">
          <label>Nome / Razão Social</label>
          <div class="val"><strong>${escapeHtml(nfse.tomadorName)}</strong></div>
        </div>
        <div class="field">
          <label>CPF / CNPJ</label>
          <div class="val mono">${escapeHtml(formatCpfCnpjDisplay(nfse.tomadorCpfCnpj))}</div>
        </div>
        <div class="field">
          <label>E-mail</label>
          <div class="val">${escapeHtml(nfse.tomadorEmail || '—')}</div>
        </div>
        ${
          nfse.tomadorAddress || nfse.tomadorCity
            ? `<div class="field" style="grid-column: span 2;">
                <label>Endereço</label>
                <div class="val">${escapeHtml(nfse.tomadorAddress || '—')}</div>
              </div>
              <div class="field">
                <label>Município / CEP</label>
                <div class="val">${escapeHtml(nfse.tomadorCity || '—')}${nfse.tomadorUf ? ` / ${escapeHtml(nfse.tomadorUf)}` : ''}${nfse.tomadorCep ? ` — ${escapeHtml(formatCepDisplay(nfse.tomadorCep))}` : ''}</div>
              </div>`
            : ''
        }
      </div>
    </div>

    <div class="section">
      <div class="section-title">Serviço Prestado</div>
      <div class="grid-3">
        <div class="field">
          <label>Código de Tributação Nacional / Municipal</label>
          <div class="val mono">${escapeHtml(formatCtribNacDisplay(nfse.cTribNac))} / ${escapeHtml(nfse.cTribMun || '—')}</div>
        </div>
        <div class="field">
          <label>Código da NBS</label>
          <div class="val mono">${escapeHtml(formatNbsDisplay(nfse.cNbs))}</div>
        </div>
        <div class="field">
          <label>Local da Prestação</label>
          <div class="val">${escapeHtml(nfse.prestadorMunicipio)} / ${escapeHtml(nfse.prestadorUf)}</div>
        </div>
        <div class="field" style="grid-column: span 3;">
          <label>Descrição do Serviço</label>
          <div class="val">${escapeHtml(nfse.description)}</div>
        </div>
      </div>
    </div>

    <div class="section">
      <div class="section-title">Tributação Municipal (ISSQN) &amp; Valor Total da NFS-e</div>
      <div class="grid-4">
        <div class="field">
          <label>Tipo de Tributação</label>
          <div class="val">Operação Tributável</div>
        </div>
        <div class="field">
          <label>Retenção do ISSQN</label>
          <div class="val">Não Retido</div>
        </div>
        <div class="field">
          <label>Valor da Operação / Serviço</label>
          <div class="val highlight">${formatMoneyBr(nfse.amount)}</div>
        </div>
        <div class="field">
          <label>Valor Líquido da NFS-e</label>
          <div class="val highlight">${formatMoneyBr(nfse.amount)}</div>
        </div>
      </div>
    </div>

    <div class="section" style="border-bottom:none;">
      <div class="section-title">Informações Complementares</div>
      <div class="val">
        Totais Aproximados dos Tributos cfe. Lei nº 12.741/2012: Alíquota no Simples Nacional: ${(nfse.pTotTribSN || 4.5).toFixed(2).replace('.', ',')}% (${formatMoneyBr(approxTaxValue)}).
        Emitida diretamente na API Sefin Nacional (Gov.br) via sistema T&amp;S ADV BOX.
      </div>
    </div>

    <div class="footer-bar">
      <span>Autenticidade verificável no Portal Nacional da NFS-e</span>
      <span class="mono">Nº ${escapeHtml(nfse.numeroNfse)} / ${escapeHtml(nfse.chaveAcesso)}</span>
    </div>
  </div>
</body>
</html>`;
}

export function openDanfsePrintWindow(nfse: IssuedNfseRecord): void {
  if (typeof window === 'undefined') return;
  const html = buildDanfseHtmlDocument(nfse);
  const w = window.open('', '_blank', 'width=900,height=980');
  if (!w) {
    alert('Permita pop-ups para visualizar/imprimir a DANFSe.');
    return;
  }
  w.document.open();
  w.document.write(html);
  w.document.close();
}
