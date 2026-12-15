import type {
  ConnectionCapabilities,
  ConnectionRecord,
  CreateQuotaSnapshotInput,
  ProviderId,
  UsageFactInput,
} from '@nexus-ai/contracts';

export interface AdapterContext {
  connectionId: string;
  accountId: string;
  provider: ProviderId;
  source: string;
  endpointUrl: string | null;
  localPath: string | null;
  apiKey: string | null;
}

export interface ProbeResult {
  status: ConnectionRecord['status'];
  capabilities: ConnectionCapabilities;
  detail: string;
}

export interface CollectResult {
  usageFacts: UsageFactInput[];
  quotas: CreateQuotaSnapshotInput[];
  detail: string;
}

export interface ProviderAdapter {
  readonly id: string;
  readonly version: string;
  probe(ctx: AdapterContext): Promise<ProbeResult>;
  collect(ctx: AdapterContext): Promise<CollectResult>;
}
