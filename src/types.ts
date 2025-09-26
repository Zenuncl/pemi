export interface CookieObject {
  name: string;
  value: string;
  httpOnly: boolean;
  secure: boolean;
  sameSite: string | null;
  path: string;
  domain: string | null;
  expires: Date | null;
  maxAge: number | null;
}

export interface SessionData {
  isAuthenticated: boolean;
  lastActivity: Date | null;
  sessionId: string | null;
}

export interface UtilityReading {
  utilityType: string;
  normalizedName?: string;
  unit?: string | null;
  name: string;
  meterNumber: string;
  startRead: number | null;
  endRead: number | null;
  consumption: number | null;
  dailyAvg: number | null;
  rawData: any;
  note?: string;
}

export interface UtilityData {
  utilityName: string;
  utilityType: string;
  data: UtilityReading[];
  dataFound: boolean;
  optionValue?: string;
  error?: string;
}

export interface ScrapingResult {
  success: boolean;
  scrapeTime: string;
  targetDate: string;
  startDate?: string;
  endDate?: string;
  apiUsed?: boolean;
  readings: Record<string, UtilityReading[]>;
  metadata?: {
    scrapeTime: string;
    targetDate: string;
    loginSuccess: boolean;
    reportsPageUrl: string;
    checkboxesChecked: boolean;
    apiUsed?: boolean;
    metersFound?: number;
    apiRecordsReturned?: number;
  };
}

export interface CheckboxInfo {
  id: string;
  text: string;
  title: string;
  html: string;
}

export interface DropdownOption {
  value: string;
  text: string;
}

export interface TableData {
  headers: string[];
  rows: string[][];
}

export interface RequestOptions {
  hostname: string;
  path: string;
  method: string;
  headers: Record<string, string>;
}

export interface HttpResponse {
  statusCode: number;
  headers: Record<string, string | string[]>;
  body: string;
  finalUrl: string;
}

export interface ApiRequest {
  date?: string;
  startDate?: string;
  endDate?: string;
  apiKey: string;
}

export interface ApiResponse {
  success: boolean;
  timestamp: string;
  data?: ScrapingResult;
  error?: string;
}

export interface ServerConfig {
  port: number;
  apiKeyPrefix: string;
  corsOrigins: string[];
  rateLimitWindowMs: number;
  rateLimitMaxRequests: number;
}

export interface ScraperConfig {
  username: string;
  password: string;
  apiKeyPrefix?: string;
  mode: 'server' | 'file';
  outputDir?: string;
  serverConfig?: ServerConfig;
}

export type UtilityType = 'Cold Water' | 'Hot Water' | 'Electricity';

export const TARGET_UTILITIES: UtilityType[] = ['Cold Water', 'Hot Water', 'Electricity'];