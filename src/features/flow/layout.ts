import ELK from 'elkjs/lib/elk.bundled.js';
import { getBezierPath, Position } from '@xyflow/react';
import type { WorkflowGraph } from '../../api/types';
import { orderStates } from '../../lib';

export const NODE_W = 176;
export const NODE_H = 104;
export const MAX_TOKENS = 40;
export const TOKEN_MS = 1200;
export const MIN_STROKE = 1;
export const MAX_STROKE = 6;

export interface Point {
  x: number;
  y: number;
}
export type Positions = Record<string, Point>;

export const edgeKey = (from: string, to: string) => `${from}\u0000${to}`;

/** Changes only when states or edges change, not when counts do. */
export function shapeKey(graph: WorkflowGraph): string {
  return JSON.stringify([
    graph.name,
    orderStates(graph),
    graph.states.map((s) => s.final),
    graph.edges.map((e) => [e.from, e.to]),
  ]);
}

const elk = new ELK();

export async function layoutGraph(graph: WorkflowGraph): Promise<Positions> {
  const order = orderStates(graph);
  const result = await elk.layout({
    id: 'root',
    layoutOptions: {
      'elk.algorithm': 'layered',
      'elk.direction': 'RIGHT',
      'elk.layered.cycleBreaking.strategy': 'MODEL_ORDER',
      'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
      'elk.spacing.nodeNode': '40',
      'elk.layered.spacing.nodeNodeBetweenLayers': '90',
    },
    children: order.map((id) => ({ id, width: NODE_W, height: NODE_H })),
    edges: graph.edges.map((e) => ({
      id: edgeKey(e.from, e.to),
      sources: [e.from],
      targets: [e.to],
    })),
  });
  const out: Positions = {};
  for (const c of result.children ?? []) out[c.id] = { x: c.x ?? 0, y: c.y ?? 0 };
  return out;
}

/** Stroke width in [MIN_STROKE, MAX_STROKE], non-decreasing in count. */
export function strokeWidth(count: number, max: number): number {
  if (max <= 0) return MIN_STROKE;
  const share = Math.min(1, Math.max(0, count / max));
  return MIN_STROKE + (MAX_STROKE - MIN_STROKE) * share;
}

export interface EdgeGeometry {
  path: string;
  sourcePosition: Position;
  targetPosition: Position;
  sourceHandle: string;
  targetHandle: string;
}

/** Forward edges run right side to left side; edges going back run along the bottom. */
export function edgeGeometry(from: Point, to: Point): EdgeGeometry {
  const back = to.x <= from.x;
  const sourcePosition = back ? Position.Bottom : Position.Right;
  const targetPosition = back ? Position.Bottom : Position.Left;
  const sx = back ? from.x + NODE_W / 2 : from.x + NODE_W;
  const sy = back ? from.y + NODE_H : from.y + NODE_H / 2;
  const tx = back ? to.x + NODE_W / 2 : to.x;
  const ty = back ? to.y + NODE_H : to.y + NODE_H / 2;
  const [path] = getBezierPath({
    sourceX: sx,
    sourceY: sy,
    targetX: tx,
    targetY: ty,
    sourcePosition,
    targetPosition,
    curvature: back ? 0.6 : 0.25,
  });
  return {
    path,
    sourcePosition,
    targetPosition,
    sourceHandle: back ? 'sb' : 'sr',
    targetHandle: back ? 'tb' : 'tl',
  };
}
