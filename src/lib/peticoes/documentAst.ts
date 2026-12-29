/**
 * ============================================================================
 * AST ESTRUTURADO DE DOCUMENTOS JURÍDICOS (SINGLE SOURCE OF TRUTH)
 * Consumido simultaneamente pelo Gerador OOXML (.docx), Impressão/PDF (HTML)
 * e Pré-visualização interativa na UI — garantindo paridade 100% fiel.
 * ============================================================================
 */

export interface InlineRun {
  text: string;
  bold?: boolean;
  italic?: boolean;
  underline?: boolean;
  isPlaceholder?: boolean;
}

export interface CalcTableRow {
  rubrica: string;
  formula?: string;
  marco: string;
  base: string;
  abatimento: string;
  subtotal: string;
  isTotal?: boolean;
  isDeduction?: boolean;
}

export type PetitionDocBlock =
  | {
      type: 'addressing';
      /** Texto em caixa alta + negrito, justificado, com respiro vertical de 60pt depois */
      text: string;
      spaceAfterPt?: number;
    }
  | {
      type: 'meta_line';
      /** Linha isolada de cabeçalho (ex.: PROCEDIMENTO..., AÇÃO DE...) — nunca concatenada */
      text: string;
      bold?: boolean;
      uppercase?: boolean;
      spaceAfterPt?: number;
    }
  | {
      type: 'action_title';
      /** Nome centralizado da ação (ex.: EXECUÇÃO POR TÍTULO EXTRAJUDICIAL) */
      text: string;
    }
  | {
      type: 'section_heading';
      /** Título de seção centralizado, CAIXA ALTA, NEGRITO, 14pt antes e 8pt depois */
      text: string;
    }
  | {
      type: 'paragraph';
      /** Parágrafo justificado, entrelinha 1,5, recuo 1ª linha 3,0 cm (1701 twips), suporta **negrito** */
      markdown: string;
      noFirstLineIndent?: boolean;
      spaceAfterPt?: number;
    }
  | {
      type: 'quote';
      /** Citação jurídica / cláusula / jurisprudência: recuo esquerdo 4,0 cm (2268 twips), entrelinha simples (1,0), múltiplos parágrafos separados */
      paragraphs: string[];
      italic?: boolean;
    }
  | {
      type: 'calc_table';
      /** Quadro estilizado "DEMONSTRATIVO DISCRIMINADO E ATUALIZADO DO DÉBITO" */
      title: string;
      subtitleLines: string[];
      rows: CalcTableRow[];
      totalLabel: string;
      totalValue: string;
      auditFooter?: string;
    }
  | {
      type: 'pedido_item';
      /** Alínea a) a h) com recuo esquerdo 1,0 cm (567 twips), SEM recuo de 1ª linha, 6pt entre itens */
      markdown: string;
    }
  | {
      type: 'closing_line';
      /** Fechamento centralizado: "Termos em que,", "Pede deferimento.", "Local, data." */
      text: string;
      spaceBeforePt?: number;
      spaceAfterPt?: number;
    }
  | {
      type: 'signatures';
      /** Bloco centralizado com nomes em CAIXA ALTA + NEGRITO e OAB abaixo em fonte normal */
      signers: Array<{
        name: string;
        oab: string;
      }>;
    };

export interface StructuredPetitionDocument {
  title: string;
  blocks: PetitionDocBlock[];
  plainText: string;
  pendingPlaceholders: string[];
}

/**
 * Faz o parse rigoroso de marcação inline:
 * - `**trecho**` -> bold: true
 * - `__trecho__` -> underline: true
 * - `[PREENCHER: ...]` -> isPlaceholder: true (preservando bold se estiver dentro de **...**)
 * Nunca descarta texto nem concatena linhas indevidamente.
 */
export function parseInlineMarkdown(
  input: string,
  defaults?: { bold?: boolean; italic?: boolean; underline?: boolean }
): InlineRun[] {
  const baseBold = Boolean(defaults?.bold);
  const baseItalic = Boolean(defaults?.italic);
  const baseUnderline = Boolean(defaults?.underline);

  if (!input) return [];

  const runs: InlineRun[] = [];

  const pushWithPlaceholders = (
    segment: string,
    style: { bold: boolean; italic: boolean; underline: boolean }
  ) => {
    if (!segment) return;
    const phParts = segment.split(/(\[PREENCHER:[^\]]+\])/g);
    for (const part of phParts) {
      if (!part) continue;
      const isPlaceholder = part.startsWith('[PREENCHER:') && part.endsWith(']');
      runs.push({
        text: part,
        bold: isPlaceholder ? true : style.bold,
        italic: style.italic,
        underline: style.underline,
        isPlaceholder,
      });
    }
  };

  // Tokeniza **negrito** e __sublinhado__ (suportando **__ambos__**)
  const tokenRegex = /(\*\*[\s\S]+?\*\*|__[\s\S]+?__)/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = tokenRegex.exec(input)) !== null) {
    if (match.index > lastIndex) {
      pushWithPlaceholders(input.slice(lastIndex, match.index), {
        bold: baseBold,
        italic: baseItalic,
        underline: baseUnderline,
      });
    }

    const token = match[0];
    if (token.startsWith('**') && token.endsWith('**')) {
      const inner = token.slice(2, -2);
      if (inner.startsWith('__') && inner.endsWith('__') && inner.length > 4) {
        pushWithPlaceholders(inner.slice(2, -2), {
          bold: true,
          italic: baseItalic,
          underline: true,
        });
      } else {
        pushWithPlaceholders(inner, {
          bold: true,
          italic: baseItalic,
          underline: baseUnderline,
        });
      }
    } else if (token.startsWith('__') && token.endsWith('__')) {
      const inner = token.slice(2, -2);
      if (inner.startsWith('**') && inner.endsWith('**') && inner.length > 4) {
        pushWithPlaceholders(inner.slice(2, -2), {
          bold: true,
          italic: baseItalic,
          underline: true,
        });
      } else {
        pushWithPlaceholders(inner, {
          bold: baseBold,
          italic: baseItalic,
          underline: true,
        });
      }
    }

    lastIndex = match.index + token.length;
  }

  if (lastIndex < input.length) {
    pushWithPlaceholders(input.slice(lastIndex), {
      bold: baseBold,
      italic: baseItalic,
      underline: baseUnderline,
    });
  }

  return runs;
}

export function stripInlineMarkdown(input: string): string {
  return input
    .replace(/\*\*([\s\S]+?)\*\*/g, '$1')
    .replace(/__([\s\S]+?)__/g, '$1');
}

/**
 * Higiene de nome da Vara do Trabalho + Comarca:
 * Evita duplicações como "Vara do Trabalho de Unaí de Unaí/MG" ou "2ª Vara de Sorocaba de Sorocaba/SP".
 */
export function normalizeVaraComarca(varaRaw: string, comarcaRaw?: string | null): string {
  const vara = (varaRaw || '').trim().replace(/\s+/g, ' ');
  const comarca = (comarcaRaw || '').trim().replace(/\s+/g, ' ');
  if (!vara) return comarca;
  if (!comarca) return vara;

  const norm = (s: string) =>
    s
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .trim();

  const varaNorm = norm(vara);
  const comarcaNorm = norm(comarca);

  // Caso 1: a vara já contém exatamente a comarca inteira (ex.: "Vara do Trabalho de Unaí/MG" e "Unaí/MG")
  if (varaNorm.includes(comarcaNorm)) {
    return vara;
  }

  // Separa cidade e UF da comarca (ex.: "Unaí/MG" ou "Unaí - MG")
  const cityUfMatch = comarca.match(/^(.+?)\s*[-/]\s*([A-Za-z]{2})$/);
  if (cityUfMatch) {
    const city = cityUfMatch[1].trim();
    const uf = cityUfMatch[2].trim().toUpperCase();
    const cityNorm = norm(city);

    if (cityNorm && varaNorm.includes(cityNorm)) {
      // Vara já tem o nome da cidade ("Vara do Trabalho de Unaí"), só acrescenta "/MG" se ainda não tiver UF
      const hasUfAlready = new RegExp(`(?:/|-|\\s)${uf.toLowerCase()}\\b`, 'i').test(varaNorm);
      return hasUfAlready ? vara : `${vara}/${uf}`;
    }
  }

  // Caso 2: a comarca não está contida na vara — concatena limpamente evitando "de de"
  if (/\bde\s*$/i.test(vara)) {
    return `${vara} ${comarca}`;
  }
  return `${vara} de ${comarca}`;
}

/**
 * Converte o AST estruturado em texto plano limpo (para botão "Copiar texto") preservando quebras.
 */
export function renderAstToPlainText(blocks: PetitionDocBlock[]): string {
  const chunks: string[] = [];

  for (const block of blocks) {
    switch (block.type) {
      case 'addressing':
        chunks.push(block.text.toUpperCase());
        break;
      case 'meta_line':
        chunks.push(block.uppercase ? block.text.toUpperCase() : block.text);
        break;
      case 'action_title':
      case 'section_heading':
        chunks.push(block.text.toUpperCase());
        break;
      case 'paragraph':
      case 'pedido_item':
        chunks.push(stripInlineMarkdown(block.markdown));
        break;
      case 'quote':
        chunks.push(block.paragraphs.map((p) => stripInlineMarkdown(p)).join('\n'));
        break;
      case 'calc_table': {
        const lines: string[] = [
          block.title.toUpperCase(),
          ...block.subtitleLines.map((l) => stripInlineMarkdown(l)),
          ...block.rows.map(
            (r) =>
              `• ${r.rubrica}${r.marco ? ` [${r.marco}]` : ''}${r.formula ? `: ${r.formula}` : ''} = ${r.subtotal}`
          ),
          `${block.totalLabel}: ${block.totalValue}`,
        ];
        if (block.auditFooter) lines.push(block.auditFooter);
        chunks.push(lines.join('\n'));
        break;
      }
      case 'closing_line':
        chunks.push(block.text);
        break;
      case 'signatures':
        chunks.push(
          block.signers.map((s) => `${s.name.toUpperCase()}\n${s.oab}`).join('\n\n')
        );
        break;
    }
  }

  return chunks.join('\n\n');
}
