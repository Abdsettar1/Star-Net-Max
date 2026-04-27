# Storage

Distributed content store. Two layers: a typed front-door and a DAG.

## Files
- `distributed-storage-types.ts` — `StoredObject`, `StorageQuery`, `StoredObjectMetadata`, `ReplicationPolicy`.
- `distributed-storage.ts` — `distributedStorage` singleton. Public API: `put(obj)`, `get(id)`, `delete(id)`, `query(filter)`. Content-addressed by SHA-256 of the canonical body. Pluggable backend (memory + IndexedDB).
- `distributed-storage-idb.ts` — IndexedDB backend. Persists object bytes + index + metadata across reloads.
- `distributed-dag.ts` — `distributedDAG` singleton. Block-structured DAG (`DAGNode`, `DAGNodeMetadata`, `StorageStats`). Used for append-only logs (flow, messaging history, site snapshots).

## Public surface
- `@/lib/starnet/core` re-exports a lightweight `DistributedStorage` (in-memory + localStorage) used by identity & flow ledger.
- `@/lib/starnet` re-exports `distributedDAG` for higher-level consumers.

## Tests
`distributed-storage.test.ts`.
