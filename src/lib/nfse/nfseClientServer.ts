import crypto from 'crypto';
import https from 'https';
import forge from 'node-forge';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { NfseEnvironment } from './types';

const VAULT_BUCKET = 'office-connectors-vault';
const PFX_OBJECT_PATH = 'nfse-a1.pfx.enc';

export interface ParsedA1Certificate {
  privateKeyPem: string;
  certificatePem: string;
  certificateChainPem: string;
  certificateBase64Der: string;
  subjectCn: string;
  cnpj: string | null;
  issuerCn: string;
  validFrom: string;
  validTo: string;
  isExpired: boolean;
  daysUntilExpiry: number;
}

function derivePfxEncryptionKey(secretSeed: string): Buffer {
  return crypto
    .createHash('sha256')
    .update(`ts-advbox-nfse-pfx-v1:${secretSeed}`)
    .digest();
}

/**
 * Abre e valida um certificado digital ICP-Brasil e-CNPJ A1 (.pfx / .p12) usando node-forge
 * (compatível com algoritmos legados RC2/3DES e modernos AES-256 em OpenSSL 3 / Vercel Node 20+).
 */
export function parseA1PfxCertificate(
  pfxBuffer: Buffer,
  passphrase: string
): ParsedA1Certificate {
  if (!pfxBuffer || pfxBuffer.length < 64) {
    throw new Error('Arquivo de certificado (.pfx/.p12) vazio ou inválido.');
  }

  let p12: forge.pkcs12.Pkcs12Pfx;
  try {
    const der = forge.util.createBuffer(pfxBuffer.toString('binary'), 'raw');
    const asn1 = forge.asn1.fromDer(der);
    p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, passphrase);
  } catch (err: unknown) {
    const raw = err instanceof Error ? err.message : '';
    if (/invalid password|mac could not be verified|pkcs#12/i.test(raw)) {
      throw new Error('Senha do certificado A1 incorreta ou arquivo .pfx corrompido.');
    }
    throw new Error(`Não foi possível abrir o certificado A1 (.pfx): ${raw || 'formato inválido'}`);
  }

  // Extrai chave privada
  const keyBags = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[
      forge.pki.oids.pkcs8ShroudedKeyBag
    ] || []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || []),
  ];
  const privateKeyObj = keyBags.find((b) => b.key)?.key;
  if (!privateKeyObj) {
    throw new Error('Nenhuma chave privada encontrada dentro do arquivo .pfx.');
  }

  // Extrai certificados X.509
  const certBags =
    p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || [];
  const certs = certBags
    .map((b) => b.cert)
    .filter((c): c is forge.pki.Certificate => Boolean(c));

  if (certs.length === 0) {
    throw new Error('Nenhum certificado X.509 encontrado dentro do arquivo .pfx.');
  }

  // Seleciona o certificado end-entity que corresponde à chave privada (módulo RSA igual)
  const rsaPriv = privateKeyObj as forge.pki.rsa.PrivateKey;
  let endEntityCert = certs[0];
  if (rsaPriv?.n) {
    const matched = certs.find((c) => {
      const pub = c.publicKey as forge.pki.rsa.PublicKey;
      return pub?.n && pub.n.toString(16) === rsaPriv.n.toString(16);
    });
    if (matched) endEntityCert = matched;
  }

  const privateKeyPem = forge.pki.privateKeyToPem(privateKeyObj);
  const certificatePem = forge.pki.certificateToPem(endEntityCert);
  const otherCertsPem = certs
    .filter((c) => c !== endEntityCert)
    .map((c) => forge.pki.certificateToPem(c));
  const certificateChainPem = [certificatePem, ...otherCertsPem].join('\n');

  // Extrai DER Base64 puro do certificado end-entity (para <X509Certificate>)
  const certDerBytes = forge.asn1.toDer(forge.pki.certificateToAsn1(endEntityCert)).getBytes();
  const certificateBase64Der = Buffer.from(certDerBytes, 'binary').toString('base64');

  const getAttr = (attrs: forge.pki.CertificateField[], shortName: string): string => {
    const found = attrs.find((a) => a.shortName === shortName || a.name === shortName);
    return found?.value ? String(found.value) : '';
  };

  const subjectCn = getAttr(endEntityCert.subject.attributes, 'CN') || 'Certificado A1';
  const issuerCn =
    getAttr(endEntityCert.issuer.attributes, 'CN') ||
    getAttr(endEntityCert.issuer.attributes, 'O') ||
    'ICP-Brasil';

  // Extrai CNPJ do CN (padrão ICP-Brasil: "RAZAO SOCIAL:12345678000199") ou de extensões SAN
  let cnpj: string | null = null;
  const cnMatch = subjectCn.match(/:(\d{14})\b/);
  if (cnMatch) {
    cnpj = cnMatch[1];
  } else {
    const allSubjectText = endEntityCert.subject.attributes
      .map((a) => String(a.value || ''))
      .join(' ');
    const fallbackMatch = allSubjectText.match(/\b(\d{14})\b/);
    if (fallbackMatch) cnpj = fallbackMatch[1];
  }

  const validFromDate = endEntityCert.validity.notBefore;
  const validToDate = endEntityCert.validity.notAfter;
  const nowMs = Date.now();
  const daysUntilExpiry = Math.floor((validToDate.getTime() - nowMs) / (1000 * 60 * 60 * 24));
  const isExpired = nowMs > validToDate.getTime();

  return {
    privateKeyPem,
    certificatePem,
    certificateChainPem,
    certificateBase64Der,
    subjectCn,
    cnpj,
    issuerCn,
    validFrom: validFromDate.toISOString(),
    validTo: validToDate.toISOString(),
    isExpired,
    daysUntilExpiry,
  };
}

export async function saveEncryptedPfxToVault(
  adminClient: SupabaseClient,
  serviceKey: string,
  pfxBuffer: Buffer
): Promise<void> {
  const { data: buckets } = await adminClient.storage.listBuckets();
  const exists =
    Array.isArray(buckets) &&
    buckets.some((b) => b.id === VAULT_BUCKET || b.name === VAULT_BUCKET);
  if (!exists) {
    await adminClient.storage.createBucket(VAULT_BUCKET, {
      public: false,
      fileSizeLimit: 2 * 1024 * 1024,
    });
  }

  const key = derivePfxEncryptionKey(serviceKey);
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(pfxBuffer), cipher.final()]);
  const tag = cipher.getAuthTag();

  const envelope = JSON.stringify({
    alg: 'aes-256-gcm',
    iv: iv.toString('base64'),
    tag: tag.toString('base64'),
    data: encrypted.toString('base64'),
  });

  const { error } = await adminClient.storage
    .from(VAULT_BUCKET)
    .upload(PFX_OBJECT_PATH, Buffer.from(envelope, 'utf8'), {
      contentType: 'application/json',
      upsert: true,
    });
  if (error) {
    throw new Error(`Falha ao salvar certificado A1 criptografado: ${error.message}`);
  }
}

export async function readEncryptedPfxFromVault(
  adminClient: SupabaseClient,
  serviceKey: string
): Promise<Buffer | null> {
  const { data, error } = await adminClient.storage
    .from(VAULT_BUCKET)
    .download(PFX_OBJECT_PATH);
  if (error || !data) return null;

  const rawText = await data.text();
  const parsed = JSON.parse(rawText) as {
    alg?: string;
    iv?: string;
    tag?: string;
    data?: string;
  };
  if (parsed.alg !== 'aes-256-gcm' || !parsed.iv || !parsed.tag || !parsed.data) {
    return null;
  }

  const key = derivePfxEncryptionKey(serviceKey);
  const decipher = crypto.createDecipheriv(
    'aes-256-gcm',
    key,
    Buffer.from(parsed.iv, 'base64')
  );
  decipher.setAuthTag(Buffer.from(parsed.tag, 'base64'));
  return Buffer.concat([
    decipher.update(Buffer.from(parsed.data, 'base64')),
    decipher.final(),
  ]);
}

export async function deleteEncryptedPfxFromVault(
  adminClient: SupabaseClient
): Promise<void> {
  await adminClient.storage.from(VAULT_BUCKET).remove([PFX_OBJECT_PATH]);
}

export function getNfseEndpoints(environment: NfseEnvironment): {
  sefinEmitUrl: string;
  adnParamBaseUrl: string;
  adnDanfseBaseUrl: string;
} {
  if (environment === 'producao') {
    return {
      sefinEmitUrl: 'https://sefin.nfse.gov.br/SefinNacional/nfse',
      adnParamBaseUrl: 'https://adn.nfse.gov.br/parametrizacao',
      adnDanfseBaseUrl: 'https://adn.nfse.gov.br/danfse',
    };
  }
  return {
    sefinEmitUrl: 'https://sefin.producaorestrita.nfse.gov.br/SefinNacional/nfse',
    adnParamBaseUrl: 'https://adn.producaorestrita.nfse.gov.br/parametrizacao',
    adnDanfseBaseUrl: 'https://adn.producaorestrita.nfse.gov.br/danfse',
  };
}

interface MtlsResponse {
  statusCode: number;
  contentType: string;
  body: Buffer;
}

/**
 * Executa requisição HTTPS com autenticação mútua (mTLS) usando o par PEM (key + cert)
 * extraído do e-CNPJ A1 via node-forge — imune a incompatibilidades OpenSSL 3 com .pfx legados.
 */
function mtlsHttpsRequest(params: {
  url: string;
  method: 'GET' | 'POST';
  privateKeyPem: string;
  certificateChainPem: string;
  jsonBody?: Record<string, unknown>;
  accept?: string;
  timeoutMs?: number;
}): Promise<MtlsResponse> {
  const {
    url,
    method,
    privateKeyPem,
    certificateChainPem,
    jsonBody,
    accept = 'application/json',
    timeoutMs = 30000,
  } = params;

  return new Promise((resolve, reject) => {
    const parsedUrl = new URL(url);
    const bodyBuf = jsonBody ? Buffer.from(JSON.stringify(jsonBody), 'utf8') : null;

    const headers: Record<string, string | number> = {
      Accept: accept,
      'User-Agent': 'TS-ADV-BOX-NFSe/1.0',
    };
    if (bodyBuf) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      headers['Content-Length'] = bodyBuf.length;
    }

    const req = https.request(
      {
        hostname: parsedUrl.hostname,
        port: parsedUrl.port ? Number(parsedUrl.port) : 443,
        path: `${parsedUrl.pathname}${parsedUrl.search}`,
        method,
        key: privateKeyPem,
        cert: certificateChainPem,
        minVersion: 'TLSv1.2',
        rejectUnauthorized: true,
        headers,
        timeout: timeoutMs,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => {
          resolve({
            statusCode: res.statusCode || 0,
            contentType: String(res.headers['content-type'] || ''),
            body: Buffer.concat(chunks),
          });
        });
      }
    );

    req.on('timeout', () => {
      req.destroy(new Error('Tempo esgotado ao conectar aos servidores da NFS-e Nacional (Gov.br).'));
    });
    req.on('error', (err) => {
      reject(err);
    });

    if (bodyBuf) req.write(bodyBuf);
    req.end();
  });
}

/**
 * Testa o handshake mTLS real com os servidores do Gov.br (ADN Parâmetros Municipais de Itu/SP).
 */
export async function testGovBrNfseConnection(params: {
  cert: ParsedA1Certificate;
  environment: NfseEnvironment;
  municipioIbge: string;
}): Promise<{
  ok: boolean;
  statusCode: number;
  message: string;
  details?: Record<string, unknown>;
}> {
  const { cert, environment, municipioIbge } = params;
  if (cert.isExpired) {
    return {
      ok: false,
      statusCode: 400,
      message: `Certificado A1 vencido em ${new Date(cert.validTo).toLocaleDateString('pt-BR')}. Renove o e-CNPJ A1.`,
    };
  }

  const endpoints = getNfseEndpoints(environment);
  const ibge = municipioIbge.replace(/\D/g, '').padStart(7, '0').slice(0, 7);
  const probeUrl = `${endpoints.adnParamBaseUrl}/${ibge}/convenio`;

  try {
    const res = await mtlsHttpsRequest({
      url: probeUrl,
      method: 'GET',
      privateKeyPem: cert.privateKeyPem,
      certificateChainPem: cert.certificateChainPem,
      timeoutMs: 20000,
    });

    const text = res.body.toString('utf8');
    let json: Record<string, unknown> | undefined;
    try {
      json = JSON.parse(text) as Record<string, unknown>;
    } catch {
      // texto simples
    }

    if (res.statusCode >= 200 && res.statusCode < 300) {
      return {
        ok: true,
        statusCode: res.statusCode,
        message: `Conexão mTLS com o Gov.br (${environment === 'producao' ? 'Produção' : 'Homologação'}) validada com sucesso! Município IBGE ${ibge} conveniado ao Padrão Nacional.`,
        details: json,
      };
    }

    if (res.statusCode === 401 || res.statusCode === 403) {
      return {
        ok: false,
        statusCode: res.statusCode,
        message: `Servidor Gov.br recusou autenticação do certificado A1 (HTTP ${res.statusCode}). Verifique se o e-CNPJ está ativo na Receita Federal.`,
      };
    }

    return {
      ok: false,
      statusCode: res.statusCode,
      message: `Gov.br respondeu HTTP ${res.statusCode} ao consultar convênio do município ${ibge}: ${text.slice(0, 200)}`,
    };
  } catch (err: unknown) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      statusCode: 502,
      message: `Falha de rede/TLS ao contatar o Gov.br: ${msg}`,
    };
  }
}

export interface SefinTransmitResult {
  ok: boolean;
  statusCode: number;
  chaveAcesso?: string;
  nfseXmlGZipB64?: string;
  idDps?: string;
  dataHoraProcessamento?: string;
  errors?: Array<{
    codigo?: string;
    descricao?: string;
    complemento?: string;
    parametros?: string[];
  }>;
  rawText?: string;
}

/**
 * Transmite a DPS assinada (dpsXmlGZipB64) via POST mTLS diretamente para a Sefin Nacional.
 */
export async function transmitDpsToSefinNacional(params: {
  cert: ParsedA1Certificate;
  environment: NfseEnvironment;
  dpsXmlGZipB64: string;
}): Promise<SefinTransmitResult> {
  const { cert, environment, dpsXmlGZipB64 } = params;
  const endpoints = getNfseEndpoints(environment);

  const res = await mtlsHttpsRequest({
    url: endpoints.sefinEmitUrl,
    method: 'POST',
    privateKeyPem: cert.privateKeyPem,
    certificateChainPem: cert.certificateChainPem,
    jsonBody: { dpsXmlGZipB64 },
    timeoutMs: 35000,
  });

  const rawText = res.body.toString('utf8');
  let json: Record<string, unknown> | null = null;
  try {
    json = JSON.parse(rawText) as Record<string, unknown>;
  } catch {
    json = null;
  }

  if (res.statusCode >= 200 && res.statusCode < 300 && json) {
    const chaveAcesso = String(json.chaveAcesso || '');
    const nfseXmlGZipB64 = String(json.nfseXmlGZipB64 || '');
    if (chaveAcesso || nfseXmlGZipB64) {
      return {
        ok: true,
        statusCode: res.statusCode,
        chaveAcesso,
        nfseXmlGZipB64,
        idDps: String(json.idDps || ''),
        dataHoraProcessamento: String(json.dataHoraProcessamento || ''),
      };
    }
  }

  // Extrai erros estruturados da Sefin Nacional (ex.: { erros: [{ Codigo, Descricao }] })
  const rawErros =
    (Array.isArray(json?.erros) ? json?.erros : null) ||
    (Array.isArray(json?.Erros) ? json?.Erros : null) ||
    (Array.isArray(json?.erro) ? json?.erro : null) ||
    [];

  const normalizedErrors = rawErros.map((item: unknown) => {
    const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
    const rawParams = obj.parametros || obj.Parametros;
    const parametros = Array.isArray(rawParams)
      ? rawParams.map((p) => String(p)).filter(Boolean)
      : typeof rawParams === 'string' && rawParams.trim()
        ? [rawParams.trim()]
        : [];
    const complemento = String(
      obj.complemento || obj.Complemento || obj.detalhe || obj.Detalhe || ''
    ).trim();
    return {
      codigo: String(obj.codigo || obj.Codigo || obj.code || ''),
      descricao: String(
        obj.descricao || obj.Descricao || obj.mensagem || obj.Mensagem || obj.message || ''
      ),
      ...(complemento ? { complemento } : {}),
      ...(parametros.length > 0 ? { parametros } : {}),
    };
  });

  if (normalizedErrors.length === 0 && json) {
    const singleMsg =
      String(json.mensagem || json.Mensagem || json.message || json.title || '').trim();
    if (singleMsg) {
      normalizedErrors.push({ codigo: `HTTP_${res.statusCode}`, descricao: singleMsg });
    }
  }

  return {
    ok: false,
    statusCode: res.statusCode,
    errors: normalizedErrors,
    rawText: rawText.slice(0, 1200),
  };
}

/**
 * Tenta baixar o PDF oficial da DANFSe no ADN do Gov.br (best-effort — retorna null se indisponível).
 */
export async function tryFetchOfficialDanfsePdf(params: {
  cert: ParsedA1Certificate;
  environment: NfseEnvironment;
  chaveAcesso: string;
}): Promise<Buffer | null> {
  const { cert, environment, chaveAcesso } = params;
  if (!chaveAcesso) return null;

  const endpoints = getNfseEndpoints(environment);
  try {
    const res = await mtlsHttpsRequest({
      url: `${endpoints.adnDanfseBaseUrl}/${encodeURIComponent(chaveAcesso)}`,
      method: 'GET',
      privateKeyPem: cert.privateKeyPem,
      certificateChainPem: cert.certificateChainPem,
      accept: 'application/pdf',
      timeoutMs: 15000,
    });
    if (
      res.statusCode >= 200 &&
      res.statusCode < 300 &&
      res.body.length > 500 &&
      res.body.subarray(0, 4).toString('ascii') === '%PDF'
    ) {
      return res.body;
    }
    return null;
  } catch {
    return null;
  }
}
