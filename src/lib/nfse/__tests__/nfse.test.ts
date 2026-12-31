import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'crypto';
import zlib from 'zlib';

import {
  attachEntryNfse,
  DEFAULT_NFSE_CONFIG,
  parseEntryNfse,
  parseFreeformAddress,
  type IssuedNfseRecord,
} from '../types';
import {
  buildDpsId,
  buildDpsXml,
  signDpsXmlAndCompress,
  XMLDSIG_NAMESPACE,
} from '../dpsXmlBuilder';

test('buildDpsId gera identificador oficial de exatamente 45 caracteres para Torres & Silva Itu/SP', () => {
  const id = buildDpsId({
    cLocEmi: '3523909',
    prestadorCnpj: '55.698.582/0001-13',
    serie: '00001',
    nDps: 1,
  });

  assert.equal(id.length, 45);
  assert.equal(id, 'DPS352390925569858200011300001000000000000001');
});

test('buildDpsXml segue estritamente a ordem XSD do Padrão Nacional e respeita regra E0121', () => {
  const built = buildDpsXml({
    config: DEFAULT_NFSE_CONFIG,
    dpsNumber: 7,
    input: {
      competenceDate: '2026-12-10',
      serviceAmount: 1621,
      description: 'Honorários advocatícios referentes à prestação de serviços jurídicos competência 12/2026.',
      tomador: {
        name: 'INSTITUTO AMELIA CURSOS E PROCEDIMENTOS ESTETICOS LTDA',
        cpfCnpj: '42.847.219/0001-70',
        email: 'bea_cibele@icloud.com',
        phone: '(11) 9833-4776',
        cep: '08.500-405',
        street: 'QUINZE DE NOVEMBRO',
        number: '650',
        neighborhood: 'VILA ROMANOPOLIS',
        cityIbge: '3515707',
        cityName: 'Ferraz de Vasconcelos',
        uf: 'SP',
      },
    },
  });

  const xml = built.infDpsInnerXml;
  // Regra E0121: tpEmit=1 não pode enviar xNome nem end dentro de <prest>
  const prestBlock = xml.match(/<prest>([\s\S]*?)<\/prest>/)?.[1] || '';
  assert.equal(prestBlock.includes('<CNPJ>55698582000113</CNPJ>'), true);
  assert.equal(prestBlock.includes('<xNome>'), false);
  assert.equal(prestBlock.includes('<end>'), false);

  // Ordem estrita em <regTrib>: opSimpNac -> regApTribSN -> regEspTrib
  assert.equal(
    prestBlock.includes('<regTrib><opSimpNac>3</opSimpNac><regApTribSN>1</regApTribSN><regEspTrib>0</regEspTrib></regTrib>'),
    true
  );

  // Ordem estrita NT 009 v1.02 em <cServ>: cTribNac -> cTribMun -> cNBS -> xDescServ
  assert.match(
    xml,
    /<cServ><cTribNac>171401<\/cTribNac><cTribMun>001<\/cTribMun><cNBS>113019000<\/cNBS><xDescServ>[^<]+<\/xDescServ><\/cServ>/
  );

  // NT 009 / v1.02: finNFSe logo após tpEmit e indDest logo após toma
  assert.equal(xml.includes('<tpEmit>1</tpEmit><finNFSe>0</finNFSe><cLocEmi>3523909</cLocEmi>'), true);
  assert.equal(xml.includes('</toma><indDest>0</indDest><serv>'), true);

  // Valor e TSDec2V2 em pTotTribSN
  assert.equal(xml.includes('<vServ>1621.00</vServ>'), true);
  assert.equal(xml.includes('<pTotTribSN>4.50</pTotTribSN>'), true);
  assert.equal(xml.includes('<tribMun><tribISSQN>1</tribISSQN><tpRetISSQN>1</tpRetISSQN></tribMun>'), true);

  // Produção (SefinNacional 1.6.0 -> v1.01): sem finNFSe/indDest e xDescServ antes de cNBS
  const prodBuilt = buildDpsXml({
    config: { ...DEFAULT_NFSE_CONFIG, environment: 'producao' },
    dpsNumber: 1,
    input: {
      competenceDate: '2026-12-29',
      serviceAmount: 1621,
      description: 'Honorários advocatícios.',
      tomador: {
        name: 'Q TAL BAR E RESTAURANTE LTDA',
        cpfCnpj: '35370590000129',
      },
    },
  });
  assert.equal(prodBuilt.layoutVersion, '1.01');
  assert.equal(prodBuilt.unsignedDpsXml.includes('versao="1.01"'), true);
  assert.equal(prodBuilt.infDpsInnerXml.includes('<finNFSe>'), false);
  assert.equal(prodBuilt.infDpsInnerXml.includes('<indDest>'), false);
  assert.match(
    prodBuilt.infDpsInnerXml,
    /<cServ><cTribNac>171401<\/cTribNac><cTribMun>001<\/cTribMun><xDescServ>[^<]+<\/xDescServ><cNBS>113019000<\/cNBS><\/cServ>/
  );
});

test('signDpsXmlAndCompress gera assinatura XMLDSig RSA-SHA256 verificável e GZip válido', () => {
  const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  const built = buildDpsXml({
    config: DEFAULT_NFSE_CONFIG,
    dpsNumber: 1,
    input: {
      competenceDate: '2026-12-31',
      serviceAmount: 2000,
      description: 'Honorários advocatícios contratuais.',
      tomador: {
        name: 'CLIENTE TESTE LTDA',
        cpfCnpj: '11222333000181',
      },
    },
  });

  const signed = signDpsXmlAndCompress({
    built,
    privateKeyPem: privateKey,
    certificateBase64Der: Buffer.from('FAKE-CERT-DER').toString('base64'),
  });

  // Descompacta e confere integridade
  const unzipped = zlib.gunzipSync(Buffer.from(signed.dpsXmlGZipB64, 'base64')).toString('utf8');
  assert.equal(unzipped, signed.signedXml);
  assert.equal(unzipped.includes('http://www.w3.org/2001/04/xmldsig-more#rsa-sha256'), true);
  assert.equal(unzipped.includes(`URI="#${built.idDps}"`), true);

  // Verifica matematicamente a assinatura RSA-SHA256 sobre <SignedInfo> canonicalizado
  const signedInfoInner = unzipped.match(/<SignedInfo>([\s\S]*?)<\/SignedInfo>/)?.[1] || '';
  const signedInfoCanonical = `<SignedInfo xmlns="${XMLDSIG_NAMESPACE}">${signedInfoInner}</SignedInfo>`;
  const verifier = crypto.createVerify('RSA-SHA256');
  verifier.update(signedInfoCanonical, 'utf8');
  verifier.end();
  assert.equal(verifier.verify(publicKey, signed.signatureValue, 'base64'), true);
});

test('attachEntryNfse e parseEntryNfse preservam anotações originais e recuperam dados da NF', () => {
  const rec: IssuedNfseRecord = {
    environment: 'homologacao',
    chaveAcesso: '352390922556985820001130000000000001261270000UKLN0',
    numeroNfse: '1',
    numeroDps: 1,
    serieDps: '00001',
    idDps: 'DPS352390925569858200011300001000000000000001',
    issuedAt: '2026-12-31T13:00:00Z',
    competenceDate: '2026-12-31',
    amount: 1621,
    tomadorName: 'INSTITUTO AMELIA',
    tomadorCpfCnpj: '42847219000170',
    description: 'Honorários advocatícios',
    cTribNac: '171401',
    cTribMun: '001',
    cNbs: '113019000',
    pTotTribSN: 4.5,
    prestadorCnpj: '55698582000113',
    prestadorRazaoSocial: 'Torres & Silva Advogados Associados',
    prestadorMunicipio: 'Itu',
    prestadorUf: 'SP',
    prestadorEndereco: 'R CARLOS SCALET, 58',
    prestadorCep: '13310131',
    prestadorEmail: 'contato@torresesilvaadvocacia.com.br',
    prestadorTelefone: '11955996164',
    status: 'autorizada',
  };

  const merged = attachEntryNfse('Parcela paga via PIX no Bradesco.', rec);
  const parsed = parseEntryNfse(merged);
  assert.equal(parsed.cleanNotes, 'Parcela paga via PIX no Bradesco.');
  assert.equal(parsed.nfse?.chaveAcesso, rec.chaveAcesso);
  assert.equal(parsed.nfse?.numeroNfse, '1');

  const addr = parseFreeformAddress('Quinze de Novembro, 650, Vila Romanopolis, Ferraz de Vasconcelos/SP, CEP 08500-405');
  assert.equal(addr.cep, '08500405');
  assert.equal(addr.uf, 'SP');
  assert.equal(addr.number, '650');
});
