# Check Environment

Validate environment configuration for njangi-on-chain development.

## Task

1. Check that .env.local exists and has required variables
2. Verify key environment variables are set:
   - NEXT_PUBLIC_PACKAGE_ID
   - ZKLOGIN_SESSION_ENC_KEY (required once DATABASE_URL is set)
   - Database connection strings
   - The active network's Enoki API key (server-only `ENOKI_API_KEY_TESTNET` / `ENOKI_API_KEY_MAINNET`)
   - API keys for Cetus, NAVI
3. Check that package IDs match deployed contracts
4. Flag any `NEXT_PUBLIC_ENOKI*` variable: Next.js inlines it into the browser bundle, so it must never hold the Enoki key
5. Report any missing or misconfigured variables

## Required Variables

### Core
- `NEXT_PUBLIC_PACKAGE_ID` - Move package ID (auto-updated by build script)
- `ZKLOGIN_SESSION_ENC_KEY` - AES-256 key (32 bytes, hex or base64) that encrypts zkLogin sessions at rest; `npm run generate:secrets` fills it in, and `npm run validate:env` requires it once `DATABASE_URL` is set

### Services
- Cetus API keys/endpoints
- NAVI protocol addresses
- Enoki API key: `ENOKI_API_KEY_TESTNET` / `ENOKI_API_KEY_MAINNET` (server-only)

### Database
- SQLite/PostgreSQL connection strings
- Database migration status

## Success Criteria

- All required variables are set
- Package IDs are valid and deployed
- Services are reachable
- Database is accessible
- No configuration warnings

## Notes

- Package ID updates automatically when deploying contracts
- zkLogin needs no local services: salts and zkProofs come from Enoki
- Check CLAUDE.md for full environment setup instructions
