/**
 * Re-TRAC Plugin Entry Point
 * Main entry point for the OpenClaw Re-TRAC plugin
 */
import type { OpenClawPluginApi } from 'openclaw/plugin-sdk';
/**
 * Plugin main function
 * This is called by OpenClaw when loading the plugin
 */
export default function retracPlugin(api: OpenClawPluginApi): {
    name: string;
    version: string;
    description: string;
};
export type { RetracPluginConfig } from './types.js';
export { trajectoryStateManager } from './trajectory-state-manager.js';
export { FileTrajectoryStorage } from './storage.js';
//# sourceMappingURL=index.d.ts.map