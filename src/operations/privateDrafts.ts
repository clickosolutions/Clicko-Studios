import type { AIMemoryEntry, ClientIntelligenceProfile, CreativeIdea, LearningSignal, LibraryAsset, Post, StrategyCampaign } from '../types';
export const draftCollections = ['clients', 'campaigns', 'creativeIdeas', 'learningSignals', 'assets', 'posts', 'aiMemory'] as const;
/** Private legacy drafts, never authentication, billing, OAuth or authoritative job state. */
export type PrivateDraftData = {
  clients: ClientIntelligenceProfile[]; campaigns: StrategyCampaign[]; creativeIdeas: CreativeIdea[];
  learningSignals: LearningSignal[]; assets: LibraryAsset[]; posts: Post[]; aiMemory: AIMemoryEntry[];
};
export type PrivateDraftDocument = { revision: number; updatedAt: string; checksum: string; data: PrivateDraftData };
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return '[' + value.map(canonicalJson).join(',') + ']';
  if (value && typeof value === 'object') return '{' + Object.keys(value).sort().filter(key => (value as Record<string,unknown>)[key] !== undefined)
    .map(key => JSON.stringify(key) + ':' + canonicalJson((value as Record<string,unknown>)[key])).join(',') + '}';
  return JSON.stringify(value) ?? 'null';
}
export function pickPrivateDrafts(state: PrivateDraftData): PrivateDraftData {
  return Object.fromEntries(draftCollections.map(key => [key, state[key]])) as PrivateDraftData;
}
