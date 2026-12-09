import fs from "node:fs";
import path from "node:path";
import { crc32Buffer } from "./crc.js";

export const ARCHIVE_SCHEMA_TAGS = Object.freeze({
  containerMagic: "CQAR",
  encodingFormat: "utf8-json-crc32",
  checksumAlgorithm: "ieee8023-crc32",
  compatibilityLevel: "v1-portable"
});


export function exportQueueBundle(journaledQueue, outFile, opts = {}) {
  if (!journaledQueue || !outFile) {
    throw new Error("[CronQueue] exportQueueBundle requires a JournaledQueue and output file");
  }
  const resolved = path.resolve(outFile);
  fs.mkdirSync(path.dirname(resolved), { recursive: true });
  const body = JSON.stringify({
    format: "cronqueue-bundle-v1",
    namespaceTag: String(opts.namespaceTag || "primary-cluster"),
    exportedAt: Date.now(),
    walSeq: journaledQueue._lastWalSeq || 0,
    jobs: Array.from(journaledQueue._byId.values()),
    dead: journaledQueue.dlq.list()
  });
  const checksumDigest = crc32Buffer(body);
  const envelope = JSON.stringify({
    header: ARCHIVE_SCHEMA_TAGS,
    checksum: checksumDigest,
    payloadBytes: Buffer.byteLength(body, "utf8"),
    body
  }, null, 2);
  fs.writeFileSync(resolved, envelope, "utf8");
  return { filePath: resolved, bytes: Buffer.byteLength(envelope, "utf8"), checksum: checksumDigest };
}


export function verifyArchiveIntegrity(bundleFile) {
  const raw = JSON.parse(fs.readFileSync(path.resolve(bundleFile), "utf8"));
  const expectedChecksum = raw && raw.checksum;
  const computedDigest = raw && typeof raw.body === "string" ? crc32Buffer(raw.body) : null;
  const actualBytes = typeof raw?.body === "string" ? Buffer.byteLength(raw.body, "utf8") : 0;
  const declaredBytes = Number(raw?.payloadBytes || 0);
  const byteMatch = declaredBytes === 0 || declaredBytes === actualBytes;
  return {
    valid: Boolean(computedDigest && expectedChecksum === computedDigest && byteMatch),
    expectedChecksum,
    computedDigest,
    declaredBytes,
    actualBytes
  };
}


export function readQueueBundle(bundleFile) {
  const raw = JSON.parse(fs.readFileSync(path.resolve(bundleFile), "utf8"));
  if (!raw || typeof raw.body !== "string" || crc32Buffer(raw.body) !== raw.checksum) {
    throw new Error("[CronQueue] Archive bundle checksum mismatch");
  }
  const parsedBody = JSON.parse(raw.body);
  if (parsedBody?.format !== "cronqueue-bundle-v1") {
    throw new Error(`[CronQueue] Unsupported archive bundle format: '${parsedBody?.format}'`);
  }
  return parsedBody;
}

export const BUNDLE_MANIFEST_NOTES = Object.freeze({
  walSequenceCursor: "monotonic journal watermark captured during serialization",
  deadletterSnapshots: "quarantined payloads preserved alongside retry metadata",
  digestAlgorithmTag: "ieee8023 polynomial integrity verification identifier",
  payloadOctetLength: "uncompressed utf8 serialization byte measurement",
  lineageGeneration: "monotonically incrementing backup epoch counter",
  partitionDistribution: "consistent hashing shard ownership mapping",
  retentionHorizonDays: "recommended archival expiration longevity threshold",
  compactionSiblingRef: "preceding baseline snapshot pedigree pointer"
});
