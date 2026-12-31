import crypto from 'crypto';
import zlib from 'zlib';
import {
  onlyDigits,
  type NfseEmitRequestInput,
  type NfseStoredConfig,
} from './types';

export const NFSE_NAMESPACE = 'http://www.sped.fazenda.gov.br/nfse';
export const XMLDSIG_NAMESPACE = 'http://www.w3.org/2000/09/xmldsig#';

function escapeXml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function sanitizeText(raw: string, maxLen: number): string {
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

/**
 * Formata data/hora atual no padrão ISO-8601 exigido pela Sefin Nacional:
 * YYYY-MM-DDTHH:mm:ss-03:00 (Horário de Brasília).
 */
export function formatDhEmiBrasilia(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(date);

  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour || '00';
  return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}:${map.second}-03:00`;
}

/**
 * Monta o identificador oficial de 45 caracteres do elemento <infDPS>:
 * "DPS" (3) + cLocEmi (7) + tpInsc (1: 2=CNPJ, 1=CPF) + inscFed (14) + serie (5) + nDPS (15)
 */
export function buildDpsId(params: {
  cLocEmi: string;
  prestadorCnpj: string;
  serie: string;
  nDps: number;
}): string {
  const cLoc = onlyDigits(params.cLocEmi).padStart(7, '0').slice(0, 7);
  const cnpj = onlyDigits(params.prestadorCnpj);
  const tpInsc = cnpj.length === 11 ? '1' : '2';
  const inscFed = cnpj.padStart(14, '0').slice(0, 14);
  const serieNum = String(Math.max(1, Number(onlyDigits(params.serie)) || 1))
    .padStart(5, '0')
    .slice(0, 5);
  const nDpsPadded = String(Math.max(1, Math.floor(params.nDps)))
    .padStart(15, '0')
    .slice(0, 15);
  return `DPS${cLoc}${tpInsc}${inscFed}${serieNum}${nDpsPadded}`;
}

export type DpsLayoutVersion = '1.00' | '1.01' | '1.02';

export interface BuiltDpsXml {
  layoutVersion: DpsLayoutVersion;
  idDps: string;
  serieDps: string;
  numeroDps: number;
  infDpsInnerXml: string;
  infDpsCanonicalXml: string;
  unsignedDpsXml: string;
}

/**
 * Gera o XML da DPS aderente ao leiaute oficial NFS-e Nacional:
 * - v1.01 (SefinNacional 1.6.0 — Produção atual): cTribNac -> cTribMun -> xDescServ -> cNBS
 * - v1.02 (SefinNacional 1.8.0 — NT 009 / Homologação): inclui finNFSe e indDest, e cTribNac -> cTribMun -> cNBS -> xDescServ
 * - Respeita regra E0121 (tpEmit=1 omite <xNome> e <end> em <prest>)
 */
export function buildDpsXml(params: {
  config: NfseStoredConfig;
  input: NfseEmitRequestInput;
  dpsNumber: number;
  layoutVersion?: DpsLayoutVersion;
  now?: Date;
}): BuiltDpsXml {
  const { config, input, dpsNumber, now = new Date() } = params;
  const layoutVersion: DpsLayoutVersion =
    params.layoutVersion || (config.environment === 'producao' ? '1.01' : '1.02');
  const isNt009 = layoutVersion === '1.02';

  const tpAmb = config.environment === 'producao' ? '1' : '2';
  const dhEmi = formatDhEmiBrasilia(now);
  const cLocEmi = onlyDigits(config.prestadorMunicipioIbge).padStart(7, '0').slice(0, 7);
  const prestCnpj = onlyDigits(config.prestadorCnpj).padStart(14, '0').slice(0, 14);
  const serieInt = Math.max(1, Number(onlyDigits(config.dpsSerie)) || 1);
  const serieXml = String(serieInt);
  const seriePadded = serieXml.padStart(5, '0');
  const nDps = Math.max(1, Math.floor(dpsNumber));
  const idDps = buildDpsId({
    cLocEmi,
    prestadorCnpj: prestCnpj,
    serie: seriePadded,
    nDps,
  });

  const dCompet = /^\d{4}-\d{2}-\d{2}$/.test(input.competenceDate)
    ? input.competenceDate
    : dhEmi.slice(0, 10);

  // Bloco <prest> — conforme regra E0121 (tpEmit=1), omite <xNome> e <end>
  const prestParts: string[] = [`<CNPJ>${prestCnpj}</CNPJ>`];
  const imClean = sanitizeText(config.prestadorIm || '', 15);
  if (imClean) prestParts.push(`<IM>${escapeXml(imClean)}</IM>`);
  const prestFone = onlyDigits(config.prestadorTelefone).slice(0, 20);
  if (prestFone.length >= 6) prestParts.push(`<fone>${prestFone}</fone>`);
  const prestEmail = sanitizeText(config.prestadorEmail || '', 80);
  if (prestEmail) prestParts.push(`<email>${escapeXml(prestEmail)}</email>`);

  const opSimpNac = config.opSimpNac || 3;
  const regEspTrib = config.regEspTrib ?? 0;
  const regTribParts: string[] = [`<opSimpNac>${opSimpNac}</opSimpNac>`];
  if (opSimpNac === 3) {
    regTribParts.push(`<regApTribSN>${config.regApTribSN || 1}</regApTribSN>`);
  }
  regTribParts.push(`<regEspTrib>${regEspTrib}</regEspTrib>`);
  prestParts.push(`<regTrib>${regTribParts.join('')}</regTrib>`);

  // Bloco <toma> (Tomador / Cliente)
  const tomaDoc = onlyDigits(input.tomador.cpfCnpj);
  if (tomaDoc.length !== 11 && tomaDoc.length !== 14) {
    throw new Error('Informe um CPF (11 dígitos) ou CNPJ (14 dígitos) válido para o tomador.');
  }
  const tomaName = sanitizeText(input.tomador.name || '', 150);
  if (tomaName.length < 2) {
    throw new Error('Informe o nome ou razão social do tomador.');
  }

  const tomaParts: string[] = [
    tomaDoc.length === 14 ? `<CNPJ>${tomaDoc}</CNPJ>` : `<CPF>${tomaDoc}</CPF>`,
    `<xNome>${escapeXml(tomaName)}</xNome>`,
  ];

  // Endereço do tomador só é enviado se todos os campos obrigatórios do XSD (<cMun>, <CEP>, <xLgr>, <nro>, <xBairro>) estiverem preenchidos
  const tomaMunIbge = onlyDigits(input.tomador.cityIbge);
  const tomaCep = onlyDigits(input.tomador.cep);
  const tomaStreet = sanitizeText(input.tomador.street || '', 255);
  const tomaNum = sanitizeText(input.tomador.number || '', 60);
  const tomaBairro = sanitizeText(input.tomador.neighborhood || '', 60);
  if (
    tomaMunIbge.length === 7 &&
    tomaCep.length === 8 &&
    tomaStreet.length >= 2 &&
    tomaNum.length >= 1 &&
    tomaBairro.length >= 2
  ) {
    tomaParts.push(
      `<end><endNac><cMun>${tomaMunIbge}</cMun><CEP>${tomaCep}</CEP></endNac>` +
        `<xLgr>${escapeXml(tomaStreet)}</xLgr>` +
        `<nro>${escapeXml(tomaNum)}</nro>` +
        `<xBairro>${escapeXml(tomaBairro)}</xBairro></end>`
    );
  }

  const tomaFone = onlyDigits(input.tomador.phone).slice(0, 20);
  if (tomaFone.length >= 6) tomaParts.push(`<fone>${tomaFone}</fone>`);
  const tomaEmail = sanitizeText(input.tomador.email || '', 80);
  if (tomaEmail) tomaParts.push(`<email>${escapeXml(tomaEmail)}</email>`);

  // Bloco <serv> (Serviço Prestado — ordem estrita do XSD NT 009 v1.02: cTribNac -> cTribMun -> cNBS -> xDescServ)
  const cTribNac = onlyDigits(input.cTribNac || config.cTribNac || '171401')
    .padStart(6, '0')
    .slice(0, 6);
  const cTribMun = sanitizeText(input.cTribMun ?? config.cTribMun ?? '', 20);
  const cNbs = onlyDigits(input.cNbs ?? config.cNbs ?? '').slice(0, 9);
  const xDescServ = sanitizeText(input.description || '', 2000);
  if (xDescServ.length < 3) {
    throw new Error('Informe a descrição dos serviços prestados.');
  }

  const cServParts: string[] = [`<cTribNac>${cTribNac}</cTribNac>`];
  if (cTribMun) cServParts.push(`<cTribMun>${escapeXml(cTribMun)}</cTribMun>`);
  if (isNt009) {
    // NT 009 (v1.02): cNBS antes de xDescServ
    if (cNbs.length === 9) cServParts.push(`<cNBS>${cNbs}</cNBS>`);
    cServParts.push(`<xDescServ>${escapeXml(xDescServ)}</xDescServ>`);
  } else {
    // v1.00 / v1.01 (SefinNacional 1.6.0): xDescServ antes de cNBS
    cServParts.push(`<xDescServ>${escapeXml(xDescServ)}</xDescServ>`);
    if (cNbs.length === 9) cServParts.push(`<cNBS>${cNbs}</cNBS>`);
  }

  const servXml =
    `<serv>` +
    `<locPrest><cLocPrestacao>${cLocEmi}</cLocPrestacao></locPrest>` +
    `<cServ>${cServParts.join('')}</cServ>` +
    `</serv>`;

  // Bloco <valores> (ordem estrita do XSD: vServPrest -> trib(tribMun -> totTrib))
  const vServNum = Number(input.serviceAmount);
  if (!Number.isFinite(vServNum) || vServNum <= 0) {
    throw new Error('Informe um valor de serviço maior que R$ 0,00.');
  }
  const vServStr = vServNum.toFixed(2);

  const pSnVal = Number(input.pTotTribSN ?? config.pTotTribSN ?? 4.5);
  const pSnClamped = Number.isFinite(pSnVal) ? Math.max(0, Math.min(99.99, pSnVal)) : 4.5;
  const pTotTribSnStr = pSnClamped.toFixed(2);

  const totTribXml =
    opSimpNac === 3
      ? `<totTrib><pTotTribSN>${pTotTribSnStr}</pTotTribSN></totTrib>`
      : `<totTrib><indTotTrib>0</indTotTrib></totTrib>`;

  const valoresXml =
    `<valores>` +
    `<vServPrest><vServ>${vServStr}</vServ></vServPrest>` +
    `<trib>` +
    `<tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>1</tpRetISSQN></tribMun>` +
    totTribXml +
    `</trib>` +
    `</valores>`;

  const infDpsBody =
    `<tpAmb>${tpAmb}</tpAmb>` +
    `<dhEmi>${dhEmi}</dhEmi>` +
    `<verAplic>TSAdvBox1.0</verAplic>` +
    `<serie>${serieXml}</serie>` +
    `<nDPS>${nDps}</nDPS>` +
    `<dCompet>${dCompet}</dCompet>` +
    `<tpEmit>1</tpEmit>` +
    (isNt009 ? `<finNFSe>0</finNFSe>` : '') +
    `<cLocEmi>${cLocEmi}</cLocEmi>` +
    `<prest>${prestParts.join('')}</prest>` +
    `<toma>${tomaParts.join('')}</toma>` +
    (isNt009 ? `<indDest>0</indDest>` : '') +
    servXml +
    valoresXml;

  const infDpsInnerXml = `<infDPS Id="${idDps}">${infDpsBody}</infDPS>`;
  // Inclusive C14N (REC-xml-c14n-20010315): default namespace xmlns é herdado do elemento pai <DPS>
  const infDpsCanonicalXml = `<infDPS xmlns="${NFSE_NAMESPACE}" Id="${idDps}">${infDpsBody}</infDPS>`;
  const unsignedDpsXml = `<?xml version="1.0" encoding="UTF-8"?><DPS xmlns="${NFSE_NAMESPACE}" versao="${layoutVersion}">${infDpsInnerXml}</DPS>`;

  return {
    layoutVersion,
    idDps,
    serieDps: seriePadded,
    numeroDps: nDps,
    infDpsInnerXml,
    infDpsCanonicalXml,
    unsignedDpsXml,
  };
}

/**
 * Assina digitalmente a DPS no padrão oficial XMLDSig Enveloped (RSA-SHA256 + C14N 20010315)
 * exigido pela Sefin Nacional da NFS-e e gera o payload `dpsXmlGZipB64`.
 */
export function signDpsXmlAndCompress(params: {
  built: BuiltDpsXml;
  privateKeyPem: string;
  certificateBase64Der: string;
}): {
  signedXml: string;
  dpsXmlGZipB64: string;
  digestValue: string;
  signatureValue: string;
} {
  const { built, privateKeyPem, certificateBase64Der } = params;

  const cleanCertB64 = certificateBase64Der.replace(/[\r\n\s]+/g, '');

  // 1. Digest SHA-256 sobre <infDPS> canonicalizado (C14N com namespace herdado)
  const digestValue = crypto
    .createHash('sha256')
    .update(Buffer.from(built.infDpsCanonicalXml, 'utf8'))
    .digest('base64');

  // 2. SignedInfo canonicalizado (C14N: xmlns herdado de <Signature>, atributos em ordem)
  const signedInfoContent =
    `<CanonicalizationMethod Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></CanonicalizationMethod>` +
    `<SignatureMethod Algorithm="http://www.w3.org/2001/04/xmldsig-more#rsa-sha256"></SignatureMethod>` +
    `<Reference URI="#${built.idDps}">` +
    `<Transforms>` +
    `<Transform Algorithm="http://www.w3.org/2000/09/xmldsig#enveloped-signature"></Transform>` +
    `<Transform Algorithm="http://www.w3.org/TR/2001/REC-xml-c14n-20010315"></Transform>` +
    `</Transforms>` +
    `<DigestMethod Algorithm="http://www.w3.org/2001/04/xmlenc#sha256"></DigestMethod>` +
    `<DigestValue>${digestValue}</DigestValue>` +
    `</Reference>`;

  const signedInfoCanonical = `<SignedInfo xmlns="${XMLDSIG_NAMESPACE}">${signedInfoContent}</SignedInfo>`;

  // 3. Assinatura RSA-SHA256 sobre <SignedInfo> canonicalizado
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(signedInfoCanonical, 'utf8');
  signer.end();
  const signatureValue = signer.sign(privateKeyPem, 'base64');

  // 4. Monta <Signature> Enveloped imediatamente após </infDPS>
  const signatureXml =
    `<Signature xmlns="${XMLDSIG_NAMESPACE}">` +
    `<SignedInfo>${signedInfoContent}</SignedInfo>` +
    `<SignatureValue>${signatureValue}</SignatureValue>` +
    `<KeyInfo><X509Data><X509Certificate>${cleanCertB64}</X509Certificate></X509Data></KeyInfo>` +
    `</Signature>`;

  const signedXml =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<DPS xmlns="${NFSE_NAMESPACE}" versao="${built.layoutVersion}">${built.infDpsInnerXml}${signatureXml}</DPS>`;

  // 5. Compacta em GZip e codifica em Base64 (campo dpsXmlGZipB64)
  const gzipped = zlib.gzipSync(Buffer.from(signedXml, 'utf8'));
  const dpsXmlGZipB64 = gzipped.toString('base64');

  return {
    signedXml,
    dpsXmlGZipB64,
    digestValue,
    signatureValue,
  };
}

/**
 * Descompacta o `nfseXmlGZipB64` retornado pela Sefin Nacional e extrai os campos principais.
 */
export function decodeNfseXmlGZipB64(nfseXmlGZipB64: string): {
  xml: string;
  numeroNfse: string;
  chaveAcesso: string;
  dhProc: string;
} {
  const buf = Buffer.from(nfseXmlGZipB64, 'base64');
  const xml = zlib.gunzipSync(buf).toString('utf8');

  const extractTag = (tag: string): string => {
    const m = xml.match(new RegExp(`<${tag}[^>]*>([^<]+)</${tag}>`, 'i'));
    return m ? m[1].trim() : '';
  };

  const idMatch = xml.match(/<infNFSe[^>]+Id="NFS([^"]+)"/i);
  const numeroNfse = extractTag('nNFSe') || extractTag('nDFSe') || '';
  const chaveAcesso = idMatch ? idMatch[1].trim() : extractTag('chNFSe');
  const dhProc = extractTag('dhProc') || new Date().toISOString();

  return { xml, numeroNfse, chaveAcesso, dhProc };
}
