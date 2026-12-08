/**
 * Tests for the report destination router and adapters.
 *
 * The adapters run in Google Apps Script, so this harness loads the real
 * Destinations.gs in a Node VM and stubs the few GAS services it uses
 * (PropertiesService, Utilities, UrlFetchApp, saveImage). No network calls.
 *
 * Run with: npm test
 */

const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SOURCE = path.join(__dirname, '..', 'apps-script', 'Destinations.gs');

function loadDestinations(options) {
  options = options || {};
  const properties = options.properties || {};
  const requests = [];
  const savedPhotos = [];

  const sandbox = {
    console,
    Logger: { log() {} },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (name) => (name in properties ? String(properties[name]) : null)
      })
    },
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' },
      Charset: { UTF_8: 'UTF_8' },
      computeDigest: (algorithm, value) => crypto.createHash('sha256').update(value).digest(),
      computeHmacSha256Signature: (value, key) => {
        const secret = typeof key === 'string' ? Buffer.from(key, 'utf8') : Buffer.from(key);
        return crypto.createHmac('sha256', secret).update(value).digest();
      },
      base64Decode: (value) => Buffer.from(String(value || ''), 'base64'),
      base64Encode: (value) => Buffer.from(value).toString('base64'),
      newBlob: (value) => ({ getBytes: () => Buffer.from(String(value)) }),
      formatDate: () => '20261208T120000Z',
      getUuid: () => '00000000-0000-4000-8000-000000000000'
    },
    UrlFetchApp: {
      fetch: (url, requestOptions) => {
        requests.push({ url: url, options: requestOptions });
        const response = (options.fetchResponse || (() => ({ code: 200, text: '' })))(url, requestOptions);
        return {
          getResponseCode: () => response.code,
          getContentText: () => response.text || ''
        };
      }
    },
    saveImage: (payload) => {
      savedPhotos.push(payload);
      if (options.saveImage) return options.saveImage(payload);
      return {
        url: 'https://drive.google.com/file/d/' + payload.index,
        name: 'photo-' + payload.index + '.jpg'
      };
    }
  };

  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  vm.runInContext(fs.readFileSync(SOURCE, 'utf8'), sandbox, { filename: 'Destinations.gs' });

  return { api: sandbox, requests, savedPhotos };
}

function report(id) {
  return {
    id: id || 'r1',
    timestamp: '2026-12-08T12:00:00.000Z',
    receiptDate: '2026-12-08',
    staffNo: '05446',
    name: 'Test Staff',
    shift: 'A',
    location: 'CBC',
    receiptRef: 'REF-1',
    uin: '1001',
    errorDescription: 'Wrong POB',
    remarks: 'Test',
    linkId: ''
  };
}

function photos(count) {
  const list = [];
  for (let i = 0; i < (count == null ? 2 : count); i++) {
    list.push({
      name: 'photo-' + (i + 1) + '.jpg',
      type: 'image/jpeg',
      data: Buffer.from('image-' + (i + 1)).toString('base64')
    });
  }
  return list;
}

function s3Properties() {
  return {
    S3_BUCKET: 'reports-bucket',
    S3_REGION: 'eu-west-1',
    S3_ACCESS_KEY_ID: 'AKIAIOSFODNN7EXAMPLE',
    S3_SECRET_ACCESS_KEY: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
    S3_PREFIX: 'errors/'
  };
}

test('catalog only exposes working, configured destinations as available', () => {
  const { api } = loadDestinations({ properties: { WEBHOOK_URL: 'https://example.test/hook' } });
  const catalog = api.destinationCatalog();
  const byId = Object.fromEntries(catalog.map((item) => [item.id, item]));

  assert.equal(byId.drive.implemented, true);
  assert.equal(byId.drive.configured, true);
  assert.equal(byId.drive.available, true);
  assert.equal(byId.webhook.configured, true);
  assert.equal(byId.s3.configured, false);
  assert.equal(byId.gcs.implemented, false);
  assert.equal(byId.gcs.available, false);
});

test('catalog never contains credentials or URLs', () => {
  const { api } = loadDestinations({ properties: s3Properties() });
  const text = JSON.stringify(api.destinationCatalog());
  assert.ok(!/AKIA|SECRET|amazonaws|https:/.test(text), text);
});

test('default destination falls back to drive when the configured default is unavailable', () => {
  const { api } = loadDestinations({ properties: { DEFAULT_DESTINATION: 's3' } });
  assert.equal(api.destinationDefault(), 'drive');

  const configured = loadDestinations({ properties: { DEFAULT_DESTINATION: 'webhook', WEBHOOK_URL: 'https://x.test/h' } });
  assert.equal(configured.api.destinationDefault(), 'webhook');
});

test('unknown and unimplemented destinations are rejected by the router', () => {
  const { api } = loadDestinations();
  const unknown = api.publishDestination('nope', report(), photos());
  assert.equal(unknown.ok, false);
  assert.match(unknown.error, /unknown destination/i);

  const scaffold = api.publishDestination('gcs', report(), photos());
  assert.equal(scaffold.ok, false);
  assert.match(scaffold.error, /not implemented/i);
});

test('drive archives each photo and returns their references', () => {
  const { api, savedPhotos } = loadDestinations();
  const result = api.publishDestination('drive', report(), photos(3));

  assert.equal(result.ok, true);
  assert.equal(result.photos.length, 3);
  assert.equal(savedPhotos.length, 3);
  assert.equal(result.photos[0].url, 'https://drive.google.com/file/d/1');
});

test('a failing photo save marks the drive archive as failed but keeps the rest', () => {
  const { api } = loadDestinations({
    saveImage: (payload) => {
      if (payload.index === 2) throw new Error('quota');
      return { url: 'https://drive.google.com/file/d/' + payload.index, name: 'p' + payload.index };
    }
  });
  const result = api.publishDestination('drive', report(), photos(3));

  assert.equal(result.ok, false);
  assert.equal(result.photos.length, 2);
  assert.match(result.error, /1 photo/);
});

test('publishReport archives in drive and reports sent for an external destination', () => {
  const { api } = loadDestinations({ properties: { WEBHOOK_URL: 'https://example.test/hook' } });
  const publication = api.destinationPublishReport(report(), photos(2), 'webhook');

  assert.equal(publication.destination, 'webhook');
  assert.equal(publication.status, 'sent');
  assert.equal(publication.error, '');
  assert.equal(publication.archive.photos.length, 2);
});

test('publishReport keeps the report and records a failed delivery', () => {
  const { api } = loadDestinations({
    properties: { WEBHOOK_URL: 'https://example.test/hook' },
    fetchResponse: () => ({ code: 500, text: 'boom' })
  });
  const publication = api.destinationPublishReport(report(), photos(1), 'webhook');

  assert.equal(publication.status, 'failed');
  assert.match(publication.error, /HTTP 500/);
  assert.equal(publication.archive.photos.length, 1);
});

test('a drive photo failure is reported as a partial archive, not a lost report', () => {
  const { api } = loadDestinations({
    saveImage: () => { throw new Error('quota'); }
  });
  const publication = api.destinationPublishReport(report(), photos(2), 'drive');

  assert.equal(publication.destination, 'drive');
  assert.equal(publication.status, 'partial');
  assert.match(publication.error, /2 photo/);
  assert.equal(publication.archive.photos.length, 0);
});

test('webhook posts the report and base64 photos with a bearer token', () => {
  const { api, requests } = loadDestinations({
    properties: { WEBHOOK_URL: 'https://example.test/hook', WEBHOOK_TOKEN: 'secret-token' },
    fetchResponse: () => ({ code: 200, text: '{"id":"hook-42"}' })
  });

  const result = api.publishDestination('webhook', report(), photos(2));
  assert.equal(result.ok, true);
  assert.equal(result.ref, 'hook-42');
  assert.equal(requests.length, 1);

  const request = requests[0];
  assert.equal(request.url, 'https://example.test/hook');
  assert.equal(request.options.method, 'post');
  assert.equal(request.options.headers.Authorization, 'Bearer secret-token');

  const body = JSON.parse(request.options.payload);
  assert.equal(body.event, 'error_report.published');
  assert.equal(body.report.id, 'r1');
  assert.equal(body.photos.length, 2);
  assert.equal(body.photos[0].base64, photos(1)[0].data);
});

test('AWS signing key matches the documented AWS example', () => {
  const { api } = loadDestinations();
  const key = api.awsSigningKey(
    'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY',
    '20150830',
    'us-east-1',
    'iam'
  );
  assert.equal(api.awsHex(key), 'c4afb1cc5771d871763a393e44b703571b55cc28424d1a5e86da6ed3c154a4b9');
});

test('S3 uploads report.json and each photo under the report id', () => {
  const { api, requests } = loadDestinations({ properties: s3Properties() });
  const result = api.publishDestination('s3', report('abc123'), photos(2));

  assert.equal(result.ok, true);
  assert.equal(result.ref, 's3://reports-bucket/errors/abc123/');
  assert.equal(requests.length, 3);

  assert.equal(
    requests[0].url,
    'https://reports-bucket.s3.eu-west-1.amazonaws.com/errors/abc123/report.json'
  );
  assert.equal(requests[1].url, 'https://reports-bucket.s3.eu-west-1.amazonaws.com/errors/abc123/photo-1.jpg');
  assert.equal(requests[2].url, 'https://reports-bucket.s3.eu-west-1.amazonaws.com/errors/abc123/photo-2.jpg');

  requests.forEach((request) => {
    assert.match(request.options.headers.Authorization, /^AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE\/20261208\/eu-west-1\/s3\/aws4_request, SignedHeaders=content-type;host;x-amz-content-sha256;x-amz-date, Signature=[0-9a-f]{64}$/);
    assert.match(request.options.headers['x-amz-content-sha256'], /^[0-9a-f]{64}$/);
    assert.equal(request.options.headers['x-amz-date'], '20261208T120000Z');
  });
});

test('S3 stops and reports the failing object', () => {
  const { api } = loadDestinations({
    properties: s3Properties(),
    fetchResponse: () => ({ code: 403, text: 'AccessDenied' })
  });
  const result = api.publishDestination('s3', report(), photos(2));

  assert.equal(result.ok, false);
  assert.match(result.error, /HTTP 403/);
  assert.match(result.error, /report\.json/);
});

test('Azure writes to the container SAS URL with a block blob header', () => {
  const { api, requests } = loadDestinations({
    properties: {
      AZURE_SAS_URL: 'https://acct.blob.core.windows.net/reports?sv=1&sig=abc',
      AZURE_PREFIX: 'errors'
    }
  });

  const result = api.publishDestination('azure', report('r9'), photos(1));
  assert.equal(result.ok, true);
  assert.equal(requests.length, 2);
  assert.equal(
    requests[0].url,
    'https://acct.blob.core.windows.net/reports/errors/r9/report.json?sv=1&sig=abc'
  );
  assert.equal(requests[0].options.headers['x-ms-blob-type'], 'BlockBlob');
  assert.equal(requests[1].url, 'https://acct.blob.core.windows.net/reports/errors/r9/photo-1.jpg?sv=1&sig=abc');
});

test('destinationPhotos accepts the legacy single image and enforces the limit', () => {
  const { api } = loadDestinations();

  const legacy = api.destinationPhotos({
    imageData: Buffer.from('legacy').toString('base64'),
    imageType: 'image/png',
    imageName: 'one.png'
  });
  assert.equal(legacy.length, 1);
  assert.equal(legacy[0].type, 'image/png');

  const many = api.destinationPhotos({ images: photos(12) });
  assert.equal(many.length, 8);

  const invalid = api.destinationPhotos({ images: [{ data: '', type: 'image/jpeg' }] });
  assert.equal(invalid.length, 0);
});
