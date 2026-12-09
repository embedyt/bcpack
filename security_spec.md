# BeamCall Firestore Security Specification

## 1. Data Invariants
1. **Profile Ownership & Identity**: A `/profiles/{userId}` document may only be read, created, or updated by the authenticated, email-verified user whose `request.auth.uid == userId` and `uid == request.auth.uid`.
2. **24-Hour BeamID Cooldown**: A user may only modify their `beamId` if `request.time >= existing().lastBeamIdChangeAt + duration.value(24, 'h')`, and must set `lastBeamIdChangeAt == request.time`.
3. **Directory Anti-Scraping**: `/beam_directory/{beamId}` supports single-document `get` by signed-in users for call routing, forbids `list` queries, and may only be written or deleted by the owner (`uid == request.auth.uid`).
4. **Contact Isolation**: Every `/contacts/{contactId}` document belongs strictly to `ownerUid == request.auth.uid`; list queries must filter by `ownerUid`.
5. **Call History Integrity**: `/call_history/{callId}` documents belong to `ownerUid == request.auth.uid`, enforce valid direction/callType/status enums and bounded duration (`0..86400`), and lock outcome fields (`status`, `durationSec`, `direction`, `callType`, `startedAt`) after creation.
6. **Signaling Boundaries**: `/call_signals/{signalId}` may only be created by `fromUid == request.auth.uid` for an existing target `toBeamId` in `beam_directory`, read only by `fromUid` or `toUid`, and deleted only by `fromUid` or `toUid`.
7. **Blocked Numbers Isolation**: Every `/blocked_numbers/{blockId}` document belongs strictly to `ownerUid == request.auth.uid`, validates `beamId` (`^[0-9]{8}$`), enforces server timestamp `createdAt == request.time`, disallows updates, and enforces `resource.data.ownerUid == request.auth.uid` on `list`.
8. **Zero-PII Blocked Lookup**: `/blocked_lookup/{lookupId}` uses `lookupId == ownerUid + '_' + blockedBeamId`, restricts writes/deletes and `list` strictly to `ownerUid == request.auth.uid`, and permits `get` only to the owner or to a signed-in caller checking `{targetUid}_{ownBeamId}` matching their own `/profiles/{uid}.beamId`.
9. **FCM Token Isolation**: `/fcm_tokens/{userId}` is strictly owner-only (`request.auth.uid == userId`), disallows `list` queries, caps stored tokens to 5 per user, and allows server-side reading only via Firebase Admin SDK with verified caller checks.

## 2. The "Dirty Dozen" Adversarial Payloads
1. **Identity Spoofing on Profile**: Creating `/profiles/victim_uid` with `{ uid: "victim_uid", ... }` while signed in as `attacker_uid` -> `PERMISSION_DENIED`.
2. **Shadow Field Injection on Contact**: Creating a contact with `{ ..., isVerified: true }` -> `PERMISSION_DENIED` (`hasOnly` rejects unknown keys).
3. **Cooldown Bypass on BeamID Update**: Updating `beamId` within 24 hours of `lastBeamIdChangeAt` -> `PERMISSION_DENIED`.
4. **Client Timestamp Forgery**: Creating a profile with `createdAt` set to a backdated client timestamp instead of `request.time` -> `PERMISSION_DENIED`.
5. **Directory Scraping**: Attempting a `list` query on `/beam_directory` -> `PERMISSION_DENIED`.
6. **Directory Hijack**: Overwriting `/beam_directory/56894696` owned by another user -> `PERMISSION_DENIED`.
7. **ID Poisoning**: Creating `/contacts/<1500_char_string>` or invalid characters `foo/bar` -> `PERMISSION_DENIED` (`isValidId` regex + size <= 128).
8. **Invalid BeamID Format**: Creating a contact with `beamId: "1234ABCD"` -> `PERMISSION_DENIED` (`^[0-9]{8}$`).
9. **Call History Outcome Tampering**: Updating `status` or `durationSec` on an existing `/call_history/{callId}` -> `PERMISSION_DENIED` (terminal fields locked).
10. **Signal Spoofing**: Creating a `/call_signals/{id}` with `fromUid: "victim_uid"` -> `PERMISSION_DENIED`.
11. **Unverified Email Bypass**: Attempting writes with `email_verified == false` -> `PERMISSION_DENIED`.
12. **Denial of Wallet Payload Bloat**: Sending a 50KB string in `displayName` or `candidate.candidate` -> `PERMISSION_DENIED` (strict `.size()` limits).
