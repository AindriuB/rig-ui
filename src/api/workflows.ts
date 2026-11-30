// Assumed shape of rig-hq 0.3.0 `GET /v1/workflows`, isolated here.
import { workflowsFixture } from './fixtures/workflows';
import type { WorkflowGraph } from './types';

export type WorkflowsResult = WorkflowGraph[] | 'unavailable';

export function onWorkflowsNotFound(): WorkflowsResult {
  return import.meta.env.VITE_WORKFLOWS_FIXTURE === '1' ? workflowsFixture : 'unavailable';
}
