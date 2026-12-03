"use client";
import { SlidersHorizontal, Trash2, X } from "lucide-react";
import type { Edge } from "@xyflow/react";
import {
  catalog,
  ports,
  portText,
  type CanvasNode,
  type Step,
} from "../../lib/playground";

export default function Inspector({
  node,
  nodes,
  edges,
  step,
  hasResult,
  locked,
  onValue,
  onConnect,
  onRemove,
  onClose,
}: {
  node: CanvasNode;
  nodes: CanvasNode[];
  edges: Edge[];
  step?: Step;
  hasResult: boolean;
  locked: boolean;
  onValue: (value: number) => void;
  onConnect: (port: string, target: string) => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const kind = node.data.kind;
  const Icon = catalog[kind].icon;
  return (
    <section className="ws-card ws-float inspector">
      <header className="card-head">
        <span>
          <SlidersHorizontal size={15} />
          Block settings
        </span>
        <button className="icon-btn" aria-label="Close" onClick={onClose}>
          <X size={16} />
        </button>
      </header>
      <div className={"insp-title tone-" + kind}>
        <span className="tile-icon">
          <Icon size={16} />
        </span>
        <div>
          <strong>{catalog[kind].label}</strong>
          <small>{node.id}</small>
        </div>
      </div>
      {["condition", "repay", "add"].includes(kind) && (
        <label className="field">
          {kind === "condition"
            ? "Health factor threshold (HF <)"
            : kind === "repay"
              ? "Repayment (USD, in USDC on-chain)"
              : "Collateral (AVAX)"}
          <input
            type="number"
            disabled={locked}
            step={kind === "condition" ? 0.05 : "any"}
            min={0}
            value={node.data.value || ""}
            onChange={(e) => onValue(Number(e.target.value))}
          />
        </label>
      )}
      {ports(kind).map((p) => (
        <label className="field" key={p}>
          {portText(p)} output
          <select
            disabled={locked}
            value={
              edges.find((e) => e.source === node.id && e.sourceHandle === p)
                ?.target ?? ""
            }
            onChange={(e) => onConnect(p, e.target.value)}
          >
            <option value="">Choose a block</option>
            {nodes
              .filter((n) => n.id !== node.id && n.data.kind !== "start")
              .map((n) => (
                <option key={n.id} value={n.id}>
                  {catalog[n.data.kind].label} · {n.id}
                </option>
              ))}
          </select>
        </label>
      ))}
      {kind === "alert" && (
        <p className="insp-state">
          When the guardian watches your loan, its live health factor reaching
          this block sends a Telegram message. Tests send nothing.
        </p>
      )}
      {hasResult && (
        <p className="insp-state">
          {step ? "Ran in this scenario." : "Skipped in this scenario."}
        </p>
      )}
      {step && (
        <details>
          <summary>Input and output</summary>
          <div className="io">
            {(["input", "output"] as const).map((side) => (
              <dl key={side}>
                <dt>{side === "input" ? "Input" : "Output"}</dt>
                {Object.entries(step[side]).map(([k, v]) => (
                  <dd key={k}>
                    <span>{k}</span>
                    <b>{v}</b>
                  </dd>
                ))}
              </dl>
            ))}
          </div>
        </details>
      )}
      {kind !== "start" && (
        <button className="danger-soft" disabled={locked} onClick={onRemove}>
          <Trash2 size={14} />
          Delete block
        </button>
      )}
    </section>
  );
}
