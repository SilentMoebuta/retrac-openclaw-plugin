/**
 * Re-TRAC Plugin Entry Point
 * Main entry point for the OpenClaw Re-TRAC plugin
 */

import type { OpenClawPluginApi } from 'openclaw/plugin-sdk';
import { registerHooks } from './hooks.js';
import { FileTrajectoryStorage } from './storage.js';
import {
  createLegacyReflectTool,
  createReflectTool,
  legacyReflectToolName,
  reflectToolName,
} from './tools/reflect-tool.js';
import {
  createLegacyPlanTool,
  createPlanTool,
  legacyPlanToolName,
  planToolName,
} from './tools/plan-tool.js';
import {
  createGetStateTool,
  createLegacyGetStateTool,
  getStateToolName,
  legacyGetStateToolName,
} from './tools/get-state-tool.js';
import type {
  RetracPluginConfig,
  OpenClawPluginToolContext,
  RetracPluginServices,
} from './types.js';

// Default configuration
const defaultConfig: RetracPluginConfig = {
  storagePath: '~/.openclaw/retrac-states',
  enableRedundancyCheck: true,
  maxStoredTrajectories: 100,
  summarizerModelSource: 'openclaw_default',
  compressionStrategy: 'rules',
};

/**
 * Plugin main function
 * This is called by OpenClaw when loading the plugin
 */
export default function retracPlugin(api: OpenClawPluginApi) {
  const userConfig = normalizePluginConfig(api.pluginConfig);
  const config: RetracPluginConfig = {
    ...defaultConfig,
    ...userConfig,
  };

  const services: RetracPluginServices = {
    storage: new FileTrajectoryStorage(config.storagePath),
    logger: api.logger,
    hostConfig: api.config,
    pluginConfig: config,
    runtime: api.runtime,
  };

  services.logger.info('[Re-TRAC] Plugin initializing...');
  services.logger.info(`[Re-TRAC] Storage path: ${config.storagePath}`);
  services.logger.info(
    `[Re-TRAC] Redundancy check: ${config.enableRedundancyCheck ? 'enabled' : 'disabled'}`
  );
  services.logger.info(
    `[Re-TRAC] Max stored trajectories per exploration group: ${config.maxStoredTrajectories}`
  );

  // Register hooks
  registerHooks(api, config, services);

  // Register preferred paper-style names first, then legacy aliases for compatibility.
  api.registerTool((ctx: OpenClawPluginToolContext) => createReflectTool(ctx, services));
  api.registerTool((ctx: OpenClawPluginToolContext) => createPlanTool(ctx, services));
  api.registerTool((ctx: OpenClawPluginToolContext) => createGetStateTool(ctx, services));
  api.registerTool((ctx: OpenClawPluginToolContext) => createLegacyReflectTool(ctx, services));
  api.registerTool((ctx: OpenClawPluginToolContext) => createLegacyPlanTool(ctx, services));
  api.registerTool((ctx: OpenClawPluginToolContext) => createLegacyGetStateTool(ctx, services));

  services.logger.info(
    `[Re-TRAC] Tools registered: ${reflectToolName}, ${planToolName}, ${getStateToolName}` +
      ` (legacy aliases: ${legacyReflectToolName}, ${legacyPlanToolName}, ${legacyGetStateToolName})`
  );

  services.logger.info('[Re-TRAC] Plugin initialized successfully');

  // Return plugin info
  return {
    name: 'Re-TRAC',
    version: '1.0.0',
    description: 'Cross-trajectory exploration and reflection framework',
  };
}

// Export types for external use
export type { RetracPluginConfig } from './types.js';
export { trajectoryStateManager } from './trajectory-state-manager.js';
export { FileTrajectoryStorage } from './storage.js';

function normalizePluginConfig(input: unknown): Partial<RetracPluginConfig> {
  if (!input || typeof input !== 'object') {
    return {};
  }

  const value = input as Record<string, unknown>;
  const config: Partial<RetracPluginConfig> = {};

  if (typeof value.storagePath === 'string' && value.storagePath.trim()) {
    config.storagePath = value.storagePath;
  }

  if (typeof value.enableRedundancyCheck === 'boolean') {
    config.enableRedundancyCheck = value.enableRedundancyCheck;
  }

  if (
    typeof value.maxStoredTrajectories === 'number' &&
    Number.isFinite(value.maxStoredTrajectories)
  ) {
    config.maxStoredTrajectories = Math.max(0, Math.floor(value.maxStoredTrajectories));
  }

  if (value.summarizerModelSource === 'openclaw_default' || value.summarizerModelSource === 'disabled') {
    config.summarizerModelSource = value.summarizerModelSource;
  }

  if (value.compressionStrategy === 'rules' || value.compressionStrategy === 'hybrid') {
    config.compressionStrategy = value.compressionStrategy;
  }

  return config;
}
