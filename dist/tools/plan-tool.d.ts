import type { AgentTool } from '@mariozechner/pi-agent-core';
import { type Static } from '@sinclair/typebox';
import type { OpenClawPluginToolContext, RetracPluginServices } from '../types.js';
export declare const planToolName = "plan_next_round";
export declare const legacyPlanToolName = "plan";
export declare const planToolSchema: import("@sinclair/typebox").TObject<{
    goal: import("@sinclair/typebox").TString;
    constraints: import("@sinclair/typebox").TOptional<import("@sinclair/typebox").TArray<import("@sinclair/typebox").TString>>;
}>;
export type PlanToolParams = Static<typeof planToolSchema>;
export declare function createPlanTool(ctx: OpenClawPluginToolContext, services: RetracPluginServices): AgentTool<typeof planToolSchema>;
export declare function createLegacyPlanTool(ctx: OpenClawPluginToolContext, services: RetracPluginServices): AgentTool<typeof planToolSchema>;
//# sourceMappingURL=plan-tool.d.ts.map