import type { AgentTool } from '@mariozechner/pi-agent-core';
import { type Static } from '@sinclair/typebox';
import type { OpenClawPluginToolContext, RetracPluginServices } from '../types.js';
export declare const getStateToolName = "get_retrac_state";
export declare const legacyGetStateToolName = "get_trajectory_state";
export declare const getStateToolSchema: import("@sinclair/typebox").TObject<{
    view: import("@sinclair/typebox").TOptional<import("@sinclair/typebox").TUnion<[import("@sinclair/typebox").TLiteral<"group">, import("@sinclair/typebox").TLiteral<"round">, import("@sinclair/typebox").TLiteral<"trajectory">, import("@sinclair/typebox").TLiteral<"all">]>>;
    detail_level: import("@sinclair/typebox").TOptional<import("@sinclair/typebox").TUnion<[import("@sinclair/typebox").TLiteral<"summary">, import("@sinclair/typebox").TLiteral<"detailed">, import("@sinclair/typebox").TLiteral<"full">]>>;
}>;
export type GetStateToolParams = Static<typeof getStateToolSchema>;
export declare function createGetStateTool(ctx: OpenClawPluginToolContext, services: RetracPluginServices): AgentTool<typeof getStateToolSchema>;
export declare function createLegacyGetStateTool(ctx: OpenClawPluginToolContext, services: RetracPluginServices): AgentTool<typeof getStateToolSchema>;
//# sourceMappingURL=get-state-tool.d.ts.map