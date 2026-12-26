# BHARVIX Security Spec (Firestore Rules)

## Data Invariants
1. Default-deny catch-all at `/databases/{database}/documents/{document=**}`.
2. User profiles, bookmarks, chat sessions, and chat messages are strictly isolated to `request.auth.uid == userId`.
3. Every write requires `request.auth.token.email_verified == true`.
4. All document IDs match `^[a-zA-Z0-9_\-]+$` and are `<= 128` chars.
5. Every string field enforces strict `.size()` bounds synchronized with `firebase-blueprint.json`.
6. Every timestamp (`createdAt`, `updatedAt`) must equal `request.time`.
7. Chat messages enforce the Master Gate check against the parent `chatSessions/{sessionId}` document.
8. All `allow list` rules evaluate `resource.data.ownerId == request.auth.uid`.
9. No shadow/ghost fields allowed (`keys().hasAll(...) && keys().hasOnly(...)`).
10. Updates are restricted via `affectedKeys().hasOnly(...)` and immutable keys (`ownerId`, `uid`, `createdAt`) cannot change.

## Adversarial Test Cases
1. Unauthenticated read/write to `/users/{uid}` -> DENIED
2. Cross-user read/write to `/users/{otherUid}/bookmarks/{id}` -> DENIED
3. Unverified email write to `/users/{uid}` -> DENIED
4. Shadow field injection (`isAdmin: true`) on profile create -> DENIED
5. Poisoned ID (`../admin` or 200-char string) on bookmark create -> DENIED
6. Spoofed `ownerId` mismatch on chat session create -> DENIED
7. Client-forged `createdAt` timestamp not equal to `request.time` -> DENIED
8. JavaScript URL (`javascript:alert(1)`) in bookmark `url` -> DENIED
9. Oversized chat message (`> 16000` chars) -> DENIED
10. Orphaned message creation without parent session -> DENIED
11. Unauthorized update to immutable `chatMessages` -> DENIED
12. Collection-level list query on `/users` -> DENIED
