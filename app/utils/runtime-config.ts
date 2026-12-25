// Runtime configuration utility
// This allows reading config from window.__RUNTIME_CONFIG__ with fallbacks to import.meta.env

import { brokerIdFrom } from "@/lib/brokerId.mjs";

declare global {
  interface Window {
    __RUNTIME_CONFIG__?: Record<string, string>;
  }
}

/**
 * Get a configuration value from runtime config with fallback to build-time env var
 * This allows changing config without rebuilds by modifying public/config.js
 */
export function getRuntimeConfig(key: string): string | undefined {
  return key === "VITE_ORDERLY_BROKER_ID" ? getBrokerId() : readConfig(key);
}

/** The broker every Orderly account made here belongs to. Never Orderly's test broker in production (brokerId.mjs). */
export function getBrokerId(): string {
  const key = "VITE_ORDERLY_BROKER_ID";
  const runtime = typeof window !== "undefined" ? window.__RUNTIME_CONFIG__?.[key] : undefined;
  return brokerIdFrom({ runtime, env: import.meta.env[key], dev: import.meta.env.DEV });
}

function readConfig(key: string): string | undefined {
  if (typeof window !== "undefined" && window.__RUNTIME_CONFIG__) {
    const value = window.__RUNTIME_CONFIG__[key];
    if (value !== undefined && value !== "") {
      return value;
    }
  }

  return import.meta.env[key];
}

/**
 * Get a boolean config value with proper parsing
 */
export function getRuntimeConfigBoolean(key: string): boolean {
  const value = getRuntimeConfig(key);
  return value === "true";
}

/**
 * Get a numeric config value with proper parsing
 */
export function getRuntimeConfigNumber(
  key: string,
  defaultValue: number = 0
): number {
  const value = getRuntimeConfig(key);
  if (!value) return defaultValue;

  const parsed = parseInt(value, 10);
  return isNaN(parsed) ? defaultValue : parsed;
}

/**
 * Get an array config value (comma-separated)
 */
export function getRuntimeConfigArray(key: string): string[] {
  const value = getRuntimeConfig(key);
  if (!value) return [];

  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
}

/**
 * Get parsed JSON config (for complex configurations)
 */
export function getRuntimeConfigJSON<T = unknown>(key: string): T | undefined {
  const value = getRuntimeConfig(key);
  if (!value) return undefined;

  try {
    return JSON.parse(value);
  } catch (e) {
    console.warn(`Error parsing JSON config for ${key}:`, e);
    return undefined;
  }
}
