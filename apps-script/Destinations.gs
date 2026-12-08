/**
 * Report destinations for the Error Report Form.
 *
 * Every destination is an adapter with the same shape:
 *
 *   {
 *     id:          short id stored with the report ("drive", "s3", ...)
 *     label:       shown in the form
 *     description: hint shown under the selector
 *     implemented: false for scaffolds that still need work
 *     isConfigured(): true when the server has everything it needs
 *     publish(report, photos): -> { ok, ref, error, photos }
 *   }
 *
 * `report` is a plain object (id, staff details, receipt, description, ...).
 * `photos` is a list of { name, type, data } where data is base64 (no prefix).
 * `publish` must never leak credentials: only the returned `ref` is stored.
 *
 * Credentials live in Apps Script > Project Settings > Script properties.
 * Nothing here is ever sent to the browser; the client only receives the
 * catalog from destinationCatalog(), which contains ids, labels and flags.
 *
 * Deployment: paste this file into the same Apps Script project as Code.gs.
 */

var DESTINATION_DEFAULT_PROPERTY = 'DEFAULT_DESTINATION';
var DESTINATION_ARCHIVE_ID = 'drive';
var DESTINATION_ERROR_LIMIT = 400;

/* ------------------------------------------------------------------ */
/* Small helpers                                                       */
/* ------------------------------------------------------------------ */

function destinationProp(name) {
  var value = '';
  try {
    value = PropertiesService.getScriptProperties().getProperty(name) || '';
  } catch (err) {
    value = '';
  }
  return String(value).trim();
}

function destinationErrorMessage(err) {
  if (err && err.message) return String(err.message);
  return String(err || 'Unknown error');
}

function destinationLimit() {
  return typeof MAX_IMAGES === 'number' ? MAX_IMAGES : 8;
}

function destinationBase64ToBytes(data) {
  return Utilities.base64Decode(String(data || ''));
}

function destinationBytes(text) {
  if (Utilities.newBlob) return Utilities.newBlob(String(text)).getBytes();
  return String(text);
}

function destinationPhotoExtension(type) {
  var mime = String(type || '').toLowerCase();
  if (mime.indexOf('png') > -1) return 'png';
  if (mime.indexOf('webp') > -1) return 'webp';
  if (mime.indexOf('gif') > -1) return 'gif';
  return 'jpg';
}

function destinationSafeName(name, index, type) {
  var text = String(name || '').replace(/[\\/:*?"<>|]/g, '').replace(/^\s+|\s+$/g, '');
  if (!text) text = 'photo-' + index + '.' + destinationPhotoExtension(type);
  return text;
}

/**
 * Normalise the submission payload into the adapter photo list.
 * Accepts the current `images` array and the old single-image fields.
 */
function destinationPhotos(payload) {
  var source = [];
  if (payload && Array.isArray(payload.images)) source = payload.images;
  if (!source.length && payload && String(payload.imageData || '')) {
    source = [{ data: payload.imageData, type: payload.imageType, name: payload.imageName }];
  }
  var limit = destinationLimit();
  var photos = [];
  for (var i = 0; i < source.length && photos.length < limit; i++) {
    var item = source[i] || {};
    var data = String(item.data || '');
    if (!data) continue;
    var type = String(item.type || 'image/jpeg').split(';')[0].trim();
    if (type.indexOf('image/') !== 0) type = 'image/jpeg';
    photos.push({
      name: destinationSafeName(item.name, photos.length + 1, type),
      type: type,
      data: data
    });
  }
  return photos;
}

/* ------------------------------------------------------------------ */
/* Drive archive (the default destination)                             */
/* ------------------------------------------------------------------ */

function destinationDrivePublish(report, photos) {
  var saved = [];
  var failed = 0;
  var lastError = '';

  for (var i = 0; i < photos.length; i++) {
    try {
      if (typeof saveImage !== 'function') {
        throw new Error('Photo storage is unavailable. Deploy Code.gs with Destinations.gs.');
      }
      var file = saveImage({
        imageData: photos[i].data,
        imageType: photos[i].type,
        imageName: photos[i].name,
        staffNo: report.staffNo,
        index: i + 1
      });
      if (file && file.url) {
        saved.push({ url: file.url, name: file.name || photos[i].name });
      } else {
        failed++;
      }
    } catch (err) {
      failed++;
      lastError = destinationErrorMessage(err);
    }
  }

  var error = '';
  if (failed) {
    error = failed + ' photo(s) could not be saved to Drive.';
    if (lastError) error += ' ' + lastError;
  }

  return {
    ok: failed === 0,
    ref: saved.length ? saved[0].url : '',
    error: error,
    photos: saved
  };
}

/* ------------------------------------------------------------------ */
/* Generic webhook / REST endpoint                                     */
/* ------------------------------------------------------------------ */

function destinationWebhookPublish(report, photos) {
  var url = destinationProp('WEBHOOK_URL');
  if (!url) {
    return { ok: false, error: 'WEBHOOK_URL is not set in Script properties.' };
  }

  var headers = {};
  var token = destinationProp('WEBHOOK_TOKEN');
  if (token) headers.Authorization = 'Bearer ' + token;

  var photoPayload = [];
  for (var i = 0; i < photos.length; i++) {
    photoPayload.push({
      name: photos[i].name,
      type: photos[i].type,
      size: photos[i].data.length,
      base64: photos[i].data
    });
  }

  var body = JSON.stringify({
    event: 'error_report.published',
    reportId: report.id,
    report: report,
    photos: photoPayload
  });

  var response = UrlFetchApp.fetch(url, {
    method: 'post',
    contentType: 'application/json',
    headers: headers,
    payload: body,
    muteHttpExceptions: true
  });

  var code = response.getResponseCode();
  var text = response.getContentText() || '';
  if (code < 200 || code >= 300) {
    return {
      ok: false,
      error: 'Webhook returned HTTP ' + code + (text ? ': ' + text.slice(0, 200) : '')
    };
  }

  var ref = '';
  try {
    var parsed = JSON.parse(text);
    ref = String(parsed.id || parsed.ref || parsed.key || parsed.url || '');
  } catch (err) {
    ref = '';
  }

  return { ok: true, ref: ref || ('HTTP ' + code), error: '' };
}

/* ------------------------------------------------------------------ */
/* AWS S3 (SigV4)                                                      */
/* ------------------------------------------------------------------ */

function awsHex(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length; i++) {
    var value = bytes[i];
    if (value < 0) value += 256;
    var hex = value.toString(16);
    out += hex.length === 1 ? '0' + hex : hex;
  }
  return out;
}

function awsSha256Hex(value) {
  return awsHex(Utilities.computeDigest(
    Utilities.DigestAlgorithm.SHA_256,
    value,
    Utilities.Charset.UTF_8
  ));
}

function awsHmac(key, value) {
  return Utilities.computeHmacSha256Signature(value, key);
}

/** Exported for tests; matches the AWS documentation example. */
function awsSigningKey(secret, dateStamp, region, service) {
  var kDate = awsHmac('AWS4' + secret, dateStamp);
  var kRegion = awsHmac(kDate, region);
  var kService = awsHmac(kRegion, service);
  return awsHmac(kService, 'aws4_request');
}

function awsUriEncode(value) {
  return encodeURIComponent(String(value)).replace(/[!'()*]/g, function (character) {
    return '%' + character.charCodeAt(0).toString(16).toUpperCase();
  });
}

function awsObjectKey(prefix, reportId, file) {
  var base = String(prefix || '').replace(/^\/+|\/+$/g, '');
  var parts = [];
  if (base) parts.push(base);
  parts.push(reportId);
  parts.push(file);
  return parts.join('/');
}

function destinationS3Put(bucket, region, accessKey, secretKey, key, bytes, contentType) {
  var host = bucket + '.s3.' + region + '.amazonaws.com';
  var canonicalUri = '/' + key.split('/').map(awsUriEncode).join('/');

  var now = new Date();
  var amzDate = Utilities.formatDate(now, 'UTC', "yyyyMMdd'T'HHmmss'Z'");
  var dateStamp = amzDate.slice(0, 8);
  var payloadHash = awsSha256Hex(bytes);

  var canonicalHeaders =
    'content-type:' + contentType + '\n' +
    'host:' + host + '\n' +
    'x-amz-content-sha256:' + payloadHash + '\n' +
    'x-amz-date:' + amzDate + '\n';
  var signedHeaders = 'content-type;host;x-amz-content-sha256;x-amz-date';
  var canonicalRequest =
    'PUT\n' + canonicalUri + '\n\n' + canonicalHeaders + '\n' + signedHeaders + '\n' + payloadHash;

  var scope = dateStamp + '/' + region + '/s3/aws4_request';
  var stringToSign =
    'AWS4-HMAC-SHA256\n' + amzDate + '\n' + scope + '\n' + awsSha256Hex(canonicalRequest);
  var signature = awsHex(awsHmac(
    awsSigningKey(secretKey, dateStamp, region, 's3'),
    stringToSign
  ));

  var authorization = 'AWS4-HMAC-SHA256 Credential=' + accessKey + '/' + scope +
    ', SignedHeaders=' + signedHeaders + ', Signature=' + signature;

  var response = UrlFetchApp.fetch('https://' + host + canonicalUri, {
    method: 'put',
    contentType: contentType,
    headers: {
      'x-amz-content-sha256': payloadHash,
      'x-amz-date': amzDate,
      Authorization: authorization
    },
    payload: bytes,
    muteHttpExceptions: true
  });

  var code = response.getResponseCode();
  if (code !== 200) {
    var text = response.getContentText() || '';
    throw new Error('S3 returned HTTP ' + code + ' for ' + key + (text ? ': ' + text.slice(0, 200) : ''));
  }
  return { key: key, host: host };
}

function destinationS3Publish(report, photos) {
  var bucket = destinationProp('S3_BUCKET');
  var region = destinationProp('S3_REGION');
  var accessKey = destinationProp('S3_ACCESS_KEY_ID');
  var secretKey = destinationProp('S3_SECRET_ACCESS_KEY');
  var prefix = destinationProp('S3_PREFIX');

  if (!bucket || !region || !accessKey || !secretKey) {
    return {
      ok: false,
      error: 'S3 is not configured. Set S3_BUCKET, S3_REGION, S3_ACCESS_KEY_ID and S3_SECRET_ACCESS_KEY in Script properties.'
    };
  }

  try {
    destinationS3Put(
      bucket, region, accessKey, secretKey,
      awsObjectKey(prefix, report.id, 'report.json'),
      destinationBytes(JSON.stringify(report)),
      'application/json'
    );
    for (var i = 0; i < photos.length; i++) {
      destinationS3Put(
        bucket, region, accessKey, secretKey,
        awsObjectKey(prefix, report.id, 'photo-' + (i + 1) + '.' + destinationPhotoExtension(photos[i].type)),
        destinationBase64ToBytes(photos[i].data),
        photos[i].type
      );
    }
  } catch (err) {
    return { ok: false, error: destinationErrorMessage(err) };
  }

  var base = prefix ? prefix.replace(/^\/+|\/+$/g, '') + '/' : '';
  return { ok: true, ref: 's3://' + bucket + '/' + base + report.id + '/', error: '' };
}

/* ------------------------------------------------------------------ */
/* Azure Blob Storage (container SAS)                                  */
/* ------------------------------------------------------------------ */

function destinationAzurePut(containerUrl, sasQuery, path, bytes, contentType) {
  var base = String(containerUrl || '').replace(/\/+$/g, '');
  var url = base + '/' + path.split('/').map(encodeURIComponent).join('/') +
    (sasQuery ? '?' + sasQuery : '');

  var response = UrlFetchApp.fetch(url, {
    method: 'put',
    contentType: contentType,
    headers: {
      'x-ms-blob-type': 'BlockBlob',
      'x-ms-version': '2021-08-06'
    },
    payload: bytes,
    muteHttpExceptions: true
  });

  var code = response.getResponseCode();
  if (code !== 201 && code !== 200) {
    var text = response.getContentText() || '';
    throw new Error('Azure Blob returned HTTP ' + code + ' for ' + path + (text ? ': ' + text.slice(0, 200) : ''));
  }
}

function destinationAzurePublish(report, photos) {
  var sasUrl = destinationProp('AZURE_SAS_URL');
  var prefix = destinationProp('AZURE_PREFIX');
  if (!sasUrl) {
    return {
      ok: false,
      error: 'Azure Blob Storage is not configured. Set AZURE_SAS_URL (container URL with a write SAS) in Script properties.'
    };
  }

  var question = sasUrl.indexOf('?');
  var containerUrl = question >= 0 ? sasUrl.slice(0, question) : sasUrl;
  var sasQuery = question >= 0 ? sasUrl.slice(question + 1) : '';
  var base = prefix ? prefix.replace(/^\/+|\/+$/g, '') + '/' : '';

  try {
    destinationAzurePut(
      containerUrl, sasQuery,
      base + report.id + '/report.json',
      destinationBytes(JSON.stringify(report)),
      'application/json'
    );
    for (var i = 0; i < photos.length; i++) {
      destinationAzurePut(
        containerUrl, sasQuery,
        base + report.id + '/photo-' + (i + 1) + '.' + destinationPhotoExtension(photos[i].type),
        destinationBase64ToBytes(photos[i].data),
        photos[i].type
      );
    }
  } catch (err) {
    return { ok: false, error: destinationErrorMessage(err) };
  }

  return { ok: true, ref: containerUrl + '/' + base + report.id + '/', error: '' };
}

/* ------------------------------------------------------------------ */
/* Scaffolds                                                           */
/* ------------------------------------------------------------------ */

function destinationScaffoldPublish(label) {
  return { ok: false, error: label + ' is scaffolded but not implemented yet. Implement its publish() in Destinations.gs.' };
}

/* ------------------------------------------------------------------ */
/* Registry and router                                                 */
/* ------------------------------------------------------------------ */

var REPORT_DESTINATION_PROVIDERS = [
  {
    id: 'drive',
    label: 'Admin list only (default)',
    description: 'Save the report in the admin sheet and the photos in the Drive folder, with no external delivery.',
    implemented: true,
    isConfigured: function () { return true; },
    publish: destinationDrivePublish
  },
  {
    id: 'webhook',
    label: 'Webhook / REST endpoint',
    description: 'POST the report and base64 photos to WEBHOOK_URL (optional bearer token).',
    implemented: true,
    isConfigured: function () { return !!destinationProp('WEBHOOK_URL'); },
    publish: destinationWebhookPublish
  },
  {
    id: 's3',
    label: 'Amazon S3',
    description: 'Upload report.json and every photo under <report id>/ in the configured bucket.',
    implemented: true,
    isConfigured: function () {
      return !!(destinationProp('S3_BUCKET') && destinationProp('S3_REGION') &&
        destinationProp('S3_ACCESS_KEY_ID') && destinationProp('S3_SECRET_ACCESS_KEY'));
    },
    publish: destinationS3Publish
  },
  {
    id: 'azure',
    label: 'Azure Blob Storage',
    description: 'Upload report.json and every photo under <report id>/ using a container SAS URL.',
    implemented: true,
    isConfigured: function () { return !!destinationProp('AZURE_SAS_URL'); },
    publish: destinationAzurePublish
  },
  {
    // Scaffold: implement with a service account JWT and the GCS JSON API.
    id: 'gcs',
    label: 'Google Cloud Storage',
    description: 'Not implemented yet. Set GCS_BUCKET and add the adapter.',
    implemented: false,
    isConfigured: function () { return !!destinationProp('GCS_BUCKET'); },
    publish: function () { return destinationScaffoldPublish('Google Cloud Storage'); }
  },
  {
    // Scaffold: use a bot token and files.getUploadURLExternal / completeUploadExternal.
    id: 'slack',
    label: 'Slack',
    description: 'Not implemented yet. Set SLACK_BOT_TOKEN and SLACK_CHANNEL, then add the adapter.',
    implemented: false,
    isConfigured: function () { return !!destinationProp('SLACK_BOT_TOKEN'); },
    publish: function () { return destinationScaffoldPublish('Slack'); }
  },
  {
    // Scaffold: create an issue and attach the photos with the Jira REST API.
    id: 'jira',
    label: 'Jira',
    description: 'Not implemented yet. Set JIRA_BASE_URL, JIRA_EMAIL, JIRA_API_TOKEN and JIRA_PROJECT_KEY.',
    implemented: false,
    isConfigured: function () {
      return !!(destinationProp('JIRA_BASE_URL') && destinationProp('JIRA_API_TOKEN') &&
        destinationProp('JIRA_PROJECT_KEY'));
    },
    publish: function () { return destinationScaffoldPublish('Jira'); }
  },
  {
    // Scaffold: create a database page and upload the photos with the Notion API.
    id: 'notion',
    label: 'Notion',
    description: 'Not implemented yet. Set NOTION_TOKEN and NOTION_DATABASE_ID.',
    implemented: false,
    isConfigured: function () {
      return !!(destinationProp('NOTION_TOKEN') && destinationProp('NOTION_DATABASE_ID'));
    },
    publish: function () { return destinationScaffoldPublish('Notion'); }
  }
];

function destinationProvider(id) {
  var wanted = String(id || '').trim();
  for (var i = 0; i < REPORT_DESTINATION_PROVIDERS.length; i++) {
    if (REPORT_DESTINATION_PROVIDERS[i].id === wanted) return REPORT_DESTINATION_PROVIDERS[i];
  }
  return null;
}

/** Safe for the public: ids, labels, descriptions and flags only. */
function destinationCatalog() {
  var catalog = [];
  for (var i = 0; i < REPORT_DESTINATION_PROVIDERS.length; i++) {
    var provider = REPORT_DESTINATION_PROVIDERS[i];
    var configured = false;
    if (provider.implemented) {
      try { configured = !!provider.isConfigured(); } catch (err) { configured = false; }
    }
    catalog.push({
      id: provider.id,
      label: provider.label,
      description: provider.description,
      implemented: !!provider.implemented,
      configured: configured,
      available: !!(provider.implemented && configured)
    });
  }
  return catalog;
}

function destinationDefault() {
  var wanted = destinationProp(DESTINATION_DEFAULT_PROPERTY) || DESTINATION_ARCHIVE_ID;
  var provider = destinationProvider(wanted);
  if (provider && provider.implemented) {
    try {
      if (provider.isConfigured()) return wanted;
    } catch (err) {
      // Fall through to the archive destination.
    }
  }
  return DESTINATION_ARCHIVE_ID;
}

/**
 * Router. Validates the id and configuration, then runs the adapter.
 * Never throws: failures are returned so the report can still be recorded.
 */
function publishDestination(id, report, photos) {
  var provider = destinationProvider(id);
  if (!provider) {
    return { ok: false, ref: '', error: 'Unknown destination "' + String(id || '') + '".', photos: [] };
  }
  if (!provider.implemented) {
    return { ok: false, ref: '', error: provider.label + ' is not implemented yet.', photos: [] };
  }
  try {
    if (!provider.isConfigured()) {
      return {
        ok: false,
        ref: '',
        error: provider.label + ' is not configured on the server. Ask the admin to set its Script properties.',
        photos: []
      };
    }
  } catch (err) {
    return { ok: false, ref: '', error: 'Could not read the destination configuration.', photos: [] };
  }

  try {
    var result = provider.publish(report, photos) || {};
    var ok = result.ok !== false;
    return {
      ok: ok,
      ref: String(result.ref || '').slice(0, 300),
      error: String(result.error || '').slice(0, DESTINATION_ERROR_LIMIT),
      photos: Array.isArray(result.photos) ? result.photos : []
    };
  } catch (err) {
    return { ok: false, ref: '', error: destinationErrorMessage(err), photos: [] };
  }
}

/**
 * Archive every report in Drive (so the admin keeps working) and deliver it
 * to the chosen destination. Returns everything the sheet row needs.
 */
function destinationPublishReport(report, photos, destinationId) {
  var requested = String(destinationId || '').trim() || destinationDefault();
  var archive = publishDestination(DESTINATION_ARCHIVE_ID, report, photos);
  var delivery = requested === DESTINATION_ARCHIVE_ID
    ? archive
    : publishDestination(requested, report, photos);

  var errors = [];
  if (archive.error) errors.push('Drive: ' + archive.error);
  if (requested !== DESTINATION_ARCHIVE_ID && delivery.error) errors.push('Delivery: ' + delivery.error);

  var status;
  if (requested === DESTINATION_ARCHIVE_ID) {
    // The row is always saved; a bad photo save is a partial archive.
    status = archive.ok ? 'archived' : 'partial';
  } else if (!delivery.ok) {
    status = 'failed';
  } else if (errors.length) {
    status = 'partial';
  } else {
    status = 'sent';
  }

  return {
    destination: requested,
    archive: archive,
    delivery: delivery,
    status: status,
    ref: requested === DESTINATION_ARCHIVE_ID ? '' : delivery.ref,
    error: errors.join(' ')
  };
}
