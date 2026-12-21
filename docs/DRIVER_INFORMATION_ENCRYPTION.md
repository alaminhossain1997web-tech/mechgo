# Driver identifier encryption

Driver NID and licence numbers are stored as AES-256-GCM ciphertext in `nidNumber` and `licenceNumber`. Their normalized values are indexed only through separate HMAC-SHA256 digests (`nidNumberDigest` and `licenceNumberDigest`). The two keys must be different, private, and backed up securely. API responses continue to omit both identifiers.

## Environment variables

Set these in local `.env` and in the production service's secret environment configuration. Each value must be 64 hexadecimal characters (32 random bytes):

- `DRIVER_INFO_ENCRYPTION_KEY` — AES-256-GCM encryption key.
- `DRIVER_INFO_HMAC_KEY` — independent HMAC-SHA256 digest key.

Generate each value independently with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. The application rejects identical key values. Do not commit either key or put it in source control. Back up both securely. Key rotation is unsupported: changing the encryption key makes existing identifiers unrecoverable to the current implementation, and the migration script rejects HMAC digests that do not match the configured HMAC key. Do not change either key without a separately planned migration procedure.

## Existing database migration

The existing module may have plaintext values and unique indexes named `nidNumber_1` and `licenceNumber_1`. Deploying the new code without migrating would leave those records unreadable to protected profile operations. Keep the service stopped during migration so writes cannot race the scan.

1. Back up MongoDB and verify the backup.
2. Configure both keys in the environment used by the migration command.
3. Stop the application and run `node scripts/migrateDriverInformationIdentifiers.js` against the intended `DB_URL`.
4. The script preflights all records, decrypts already versioned values to verify their digests, and checks normalized duplicate values before its first write. If it finds missing identifiers, a bad key/digest, or duplicates, it exits without writing and reports the record IDs to investigate.
5. On success, it stores ciphertext and HMAC digests, creates the unique sparse digest indexes, then removes the old unique indexes on ciphertext fields. It is safe to rerun with the same keys after an interrupted run.
6. Start the new application and verify create, update, and profile retrieval. Check MongoDB directly: identifier fields should start with `enc:v1:` and digest fields should be 64-character hex strings.

Do not roll back to a version that expects plaintext after migration. Restore the backup or prepare an explicit decrypting rollback with the same key if rollback is necessary. The migration is not transactional across all records; the preflight and idempotent writes allow safe reruns, but take a backup first.
