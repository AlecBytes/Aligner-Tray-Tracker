// SDK 57 creates both file systems even for :memory:. Reuse its MemoryVFS
// for the unused persistent slot so other tabs never contend for OPFS locks.
export { MemoryVFS as AccessHandlePoolVFS } from '../node_modules/expo-sqlite/web/wa-sqlite/MemoryVFS';
