require("../config/env");

const mongoose = require("mongoose");
const { requiredEnv } = require("../config/env");
const { encryptIdentifier, decryptIdentifier, identifierDigest, isEncryptedIdentifier } = require("../helpers/driverInformationCrypto");

const run = async () => {
  await mongoose.connect(requiredEnv("DB_URL"));
  const collection = mongoose.connection.collection("driverinformations");
  const records = await collection.find({}).toArray();
  const seen = { nidNumber: new Map(), licenceNumber: new Map() };
  const operations = [];

  for (const record of records) {
    const update = {};
    for (const field of ["nidNumber", "licenceNumber"]) {
      if (typeof record[field] !== "string" || !record[field]) throw new Error(`Record ${record._id} has no valid ${field}; no migration writes were made.`);
      const plaintext = isEncryptedIdentifier(record[field]) ? decryptIdentifier(record[field]) : record[field];
      const digest = identifierDigest(plaintext);
      if (record[`${field}Digest`] && record[`${field}Digest`] !== digest) throw new Error(`Digest mismatch for record ${record._id} (${field}); no migration writes were made.`);
      const duplicate = seen[field].get(digest);
      if (duplicate) throw new Error(`Duplicate ${field} values found in records ${duplicate} and ${record._id}; resolve them before migration. No migration writes were made.`);
      seen[field].set(digest, record._id);
      update[field] = isEncryptedIdentifier(record[field]) ? record[field] : encryptIdentifier(plaintext);
      update[`${field}Digest`] = digest;
    }
    operations.push({ updateOne: { filter: { _id: record._id }, update: { $set: update } } });
  }

  if (operations.length) await collection.bulkWrite(operations, { ordered: true });
  await collection.createIndex({ nidNumberDigest: 1 }, { unique: true, sparse: true, name: "nidNumberDigest_1" });
  await collection.createIndex({ licenceNumberDigest: 1 }, { unique: true, sparse: true, name: "licenceNumberDigest_1" });
  for (const name of ["nidNumber_1", "licenceNumber_1"]) {
    const indexes = await collection.indexes();
    if (indexes.some((index) => index.name === name)) await collection.dropIndex(name);
  }

  console.log(`Migrated ${operations.length} driver information record(s).`);
};

run()
  .catch((error) => { console.error(`Driver identifier migration failed: ${error.message}`); process.exitCode = 1; })
  .finally(async () => { await mongoose.disconnect(); });
