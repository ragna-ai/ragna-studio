import type { CreditUsageFeature } from '@repo/database';
import type { CreditBalance, CreditUsageEntry, CreditUsagePage } from '../services/credit.service';

export interface CreditBalanceDto {
  balanceCredits: number;
  balanceMicroCredits: string;
}

export interface CreditUsageDto {
  id: string;
  feature: CreditUsageFeature;
  provider: string;
  modelDisplayName: string;
  inputTokens: number;
  outputTokens: number;
  reasoningTokens: number | null;
  credits: number;
  createdAt: Date;
}

export interface CreditBalanceResponse {
  credit: CreditBalanceDto;
}

export interface CreditUsageListResponse {
  usages: CreditUsageDto[];
  meta: { totalCount: number };
}

function toCreditBalanceDto(balance: CreditBalance): CreditBalanceDto {
  return {
    balanceCredits: balance.balanceCredits,
    balanceMicroCredits: balance.balanceMicroCredits,
  };
}

function toCreditUsageDto(usage: CreditUsageEntry): CreditUsageDto {
  return {
    id: usage.id,
    feature: usage.feature,
    provider: usage.provider,
    modelDisplayName: usage.modelDisplayName,
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    reasoningTokens: usage.reasoningTokens,
    credits: usage.credits,
    createdAt: usage.createdAt,
  };
}

export function toCreditBalanceResponse(balance: CreditBalance): CreditBalanceResponse {
  return { credit: toCreditBalanceDto(balance) };
}

export function toCreditUsageListResponse({
  usages,
  totalCount,
}: CreditUsagePage): CreditUsageListResponse {
  return { usages: usages.map(toCreditUsageDto), meta: { totalCount } };
}
