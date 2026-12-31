import test from 'node:test';
import assert from 'node:assert/strict';

import {
  classifyPreLawsuitAttachmentSlot,
  DEFAULT_COSTA_FONSECA_SENDERS,
  extractCaseHeuristicFromEmail,
  isLikelyEmailSignatureNoise,
  matchesAuthorizedSender,
  resolveImapConfigFromSmtp,
} from '../preLawsuitEmailIntake';

const SENDER_EMAILS = DEFAULT_COSTA_FONSECA_SENDERS.map((s) => s.email);

test('resolveImapConfigFromSmtp mapeia UOL Host smtps.uhserver.com para imap.uhserver.com:993', () => {
  const cfg = resolveImapConfigFromSmtp({
    providerPreset: 'uol_host',
    host: 'smtps.uhserver.com',
  });
  assert.equal(cfg.host, 'imap.uhserver.com');
  assert.equal(cfg.port, 993);
  assert.equal(cfg.secure, true);
});

test('matchesAuthorizedSender reconhece remetentes diretas e encaminhadas (ENC/Fwd) de Costa & Fonseca', () => {
  // Direto da Luana
  const direct = matchesAuthorizedSender({
    fromEmail: 'luanaadvcostafonseca@gmail.com',
    subject: 'Execução - GILSON DOS SANTOS ROCHA',
    authorizedEmails: SENDER_EMAILS,
    includeForwarded: true,
  });
  assert.equal(direct.matched, true);
  assert.equal(direct.viaForward, false);

  // Encaminhado por Márcio para contato@torresesilvaadvocacia.com.br vindo da Caroline
  const forwarded = matchesAuthorizedSender({
    fromEmail: 'marcio@torresesilvaadvocacia.com.br',
    subject: 'ENC: Documentos para execução - MARIA DA SILVA',
    bodySnippet:
      '---------- Forwarded message ---------\nDe: Caroline Sousa Moreira <carolineescritorioacf@gmail.com>\nPara: marcio@torresesilvaadvocacia.com.br',
    authorizedEmails: SENDER_EMAILS,
    includeForwarded: true,
  });
  assert.equal(forwarded.matched, true);
  assert.equal(forwarded.viaForward, true);
  assert.equal(forwarded.matchedSenderEmail, 'carolineescritorioacf@gmail.com');

  // E-mail aleatório de terceiro não autorizado
  const outsider = matchesAuthorizedSender({
    fromEmail: 'newsletter@loja.com.br',
    subject: 'Promoção semanal',
    bodySnippet: 'Confira ofertas imperdíveis',
    authorizedEmails: SENDER_EMAILS,
    includeForwarded: true,
  });
  assert.equal(outsider.matched, false);
});

test('extractCaseHeuristicFromEmail extrai nome do executado, CNJ, CPF e ignora CNPJ do Costa & Fonseca', () => {
  const res = extractCaseHeuristicFromEmail({
    subject: 'ENC: Execução Honorários Costa & Fonseca - GILSON DOS SANTOS ROCHA',
    bodyText:
      'Cliente: ALONSO, COSTA & FONSECA (18.325.147/0001-17)\nExecutado: Gilson dos Santos Rocha\nCPF: 123.456.789-00\nProcesso TRT: 0011275-32.2026.5.03.0096\nValor da causa: R$ 59.769,54 — multa 15%',
    attachmentNames: ['ATA DE AUDIENCIA.pdf', 'CONTRATO DE HONORARIOS.pdf'],
  });

  assert.equal(res.opposingPartyName, 'GILSON DOS SANTOS ROCHA');
  assert.equal(res.opposingPartyCpfCnpj, '123.456.789-00');
  assert.equal(res.originProcessNumber, '0011275-32.2026.5.03.0096');
  assert.equal(res.estimatedValue, 'R$ 59.769,54');
  assert.equal(res.finePercent, '15%');
});

test('classifyPreLawsuitAttachmentSlot classifica os 5 documentos essenciais e filtra assinaturas inline', () => {
  assert.equal(classifyPreLawsuitAttachmentSlot('ATA DE AUDIENCIA.pdf'), 'ata_sentenca');
  assert.equal(classifyPreLawsuitAttachmentSlot('Contrato de Honorarios.pdf'), 'contrato_honorarios');
  assert.equal(classifyPreLawsuitAttachmentSlot('Procuracao assinada.pdf'), 'procuracao');
  assert.equal(classifyPreLawsuitAttachmentSlot('Peticao Inicial TRT.pdf'), 'peticao_inicial_origem');
  assert.equal(classifyPreLawsuitAttachmentSlot('print_whatsapp_aviso.png'), 'conversas_whatsapp');

  assert.equal(
    isLikelyEmailSignatureNoise({
      fileName: 'image001.png',
      contentType: 'image/png',
      sizeBytes: 3400,
      contentDisposition: 'inline',
    }),
    true
  );
  assert.equal(
    isLikelyEmailSignatureNoise({
      fileName: 'ATA_AUDIENCIA.pdf',
      contentType: 'application/pdf',
      sizeBytes: 5000,
      contentDisposition: 'attachment',
    }),
    false
  );
});
