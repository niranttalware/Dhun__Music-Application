// Backblaze B2 helper (S3-compatible API).
// A song/cover value like "b2:Apna Bana Le.mp3" means "file in the private B2 bucket".
// We turn it into a short-lived signed link, so the bucket can stay private (no card needed).
const {
  S3Client,
  GetObjectCommand,
  ListObjectVersionsCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} = require("@aws-sdk/client-s3");
const { Upload } = require("@aws-sdk/lib-storage");
const { getSignedUrl } = require("@aws-sdk/s3-request-presigner");

const { B2_KEY_ID, B2_APPLICATION_KEY, B2_BUCKET, B2_ENDPOINT } = process.env;
const enabled = Boolean(B2_KEY_ID && B2_APPLICATION_KEY && B2_BUCKET && B2_ENDPOINT);

let client = null;
if (enabled) {
  const host = B2_ENDPOINT.replace(/^https?:\/\//, "").replace(/\/$/, "");
  client = new S3Client({
    region: (host.match(/^s3\.([^.]+)\./) || [])[1] || "us-west-004",
    endpoint: `https://${host}`,
    forcePathStyle: true,
    credentials: { accessKeyId: B2_KEY_ID, secretAccessKey: B2_APPLICATION_KEY },
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
}

const isB2Ref = (v) => typeof v === "string" && v.startsWith("b2:");
const keyOf = (ref) => ref.slice(3);

// "b2:file.mp3" -> signed https link. Any other value (normal URL / local path) is returned as is.
// The link is signed as of the start of the current UTC day, so it is IDENTICAL for the whole
// day (and valid for at least 2 more days). That lets browsers cache covers and songs instead of
// downloading them again on every page view - which also saves your free download allowance.
// Signing is slow (about 4 ms per link, so ~2 s for a library of 500 covers) and the result is the same
// all day, so each link is remembered until the UTC day changes.
let signedDay = "";
const signed = new Map(); // "b2:file.jpg" -> signed link
async function resolveUrl(value) {
  if (!isB2Ref(value) || !enabled) return value;
  const signingDate = new Date();
  signingDate.setUTCHours(0, 0, 0, 0);
  const day = signingDate.toISOString();
  if (day !== signedDay) { signed.clear(); signedDay = day; }
  const hit = signed.get(value);
  if (hit) return hit;
  const url = await getSignedUrl(
    client,
    new GetObjectCommand({ Bucket: B2_BUCKET, Key: keyOf(value), ResponseCacheControl: "public, max-age=86400" }),
    { expiresIn: 3 * 24 * 60 * 60, signingDate }
  );
  signed.set(value, url);
  return url;
}

const sizes = new Map();
/** Size in bytes of a "b2:..." file (cached). */
async function sizeOf(ref) {
  if (!isB2Ref(ref) || !enabled) return 0;
  if (sizes.has(ref)) return sizes.get(ref);
  const head = await client.send(new HeadObjectCommand({ Bucket: B2_BUCKET, Key: keyOf(ref) }));
  sizes.set(ref, head.ContentLength || 0);
  return head.ContentLength || 0;
}
const forgetSize = (ref) => sizes.delete(ref);

// Permanently removes a file from the bucket, including every old version
// (a plain delete in B2 only hides it and the data would still use your 10 GB).
async function deleteFile(ref) {
  if (!isB2Ref(ref)) return 0;
  if (!enabled) throw new Error("B2 is not configured in .env");
  const Key = keyOf(ref);
  sizes.delete(ref);
  let removed = 0;
  let keyMarker, versionMarker;
  do {
    const page = await client.send(
      new ListObjectVersionsCommand({
        Bucket: B2_BUCKET,
        Prefix: Key,
        KeyMarker: keyMarker,
        VersionIdMarker: versionMarker,
      })
    );
    const items = [...(page.Versions || []), ...(page.DeleteMarkers || [])].filter((o) => o.Key === Key);
    for (const o of items) {
      await client.send(new DeleteObjectCommand({ Bucket: B2_BUCKET, Key, VersionId: o.VersionId }));
      removed++;
    }
    keyMarker = page.IsTruncated ? page.NextKeyMarker : undefined;
    versionMarker = page.IsTruncated ? page.NextVersionIdMarker : undefined;
  } while (keyMarker);
  return removed;
}

async function exists(key) {
  try {
    await client.send(new HeadObjectCommand({ Bucket: B2_BUCKET, Key: key }));
    return true;
  } catch (err) {
    if (err.$metadata?.httpStatusCode === 404 || err.name === "NotFound") return false;
    throw err;
  }
}

// Streams a file (e.g. the incoming HTTP request) into the bucket without holding it in memory.
async function uploadStream(key, body, contentType) {
  if (!enabled) throw new Error("B2 is not configured in .env");
  await new Upload({
    client,
    params: { Bucket: B2_BUCKET, Key: key, Body: body, ContentType: contentType },
  }).done();
}

// Total bytes stored in the bucket. Backblaze bills every stored version of a file,
// so old versions (e.g. from overwrites) are counted too and reported separately.
async function usage() {
  if (!enabled) return null;
  const files = new Set();
  let usedBytes = 0, oldVersionBytes = 0, versionCount = 0;
  let keyMarker, versionMarker;
  do {
    const page = await client.send(
      new ListObjectVersionsCommand({ Bucket: B2_BUCKET, KeyMarker: keyMarker, VersionIdMarker: versionMarker, MaxKeys: 1000 })
    );
    for (const v of page.Versions || []) {
      usedBytes += v.Size || 0;
      versionCount++;
      files.add(v.Key);
      if (!v.IsLatest) oldVersionBytes += v.Size || 0;
    }
    keyMarker = page.IsTruncated ? page.NextKeyMarker : undefined;
    versionMarker = page.IsTruncated ? page.NextVersionIdMarker : undefined;
  } while (keyMarker);
  return { usedBytes, oldVersionBytes, versionCount, fileCount: files.size };
}

module.exports = { enabled, isB2Ref, resolveUrl, sizeOf, forgetSize, deleteFile, exists, uploadStream, usage };
