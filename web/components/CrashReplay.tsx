"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { Pause, Play, RotateCcw } from "lucide-react";
import type { Replay } from "../lib/backtest";
import "./site.css";

const DURATION = 9000;
const CEILING = 2.5; // a nearly repaid loan has a huge health factor that would flatten the chart
const fmt = (value: number, digits = 2) =>
  value.toLocaleString("en", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
const day = (t: number, hour = false) =>
  new Date(t * 1000).toLocaleString("en", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    ...(hour ? { hour: "2-digit", minute: "2-digit", hour12: false } : {}),
  });

// Draws one window hour by hour: the same loan with the plan and without it.
export default function CrashReplay({
  data,
  compact = false,
  onPath,
}: {
  data: Replay;
  compact?: boolean;
  onPath?: (path: string[]) => void;
}) {
  const last = data.points.length - 1;
  const [head, setHead] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [hover, setHover] = useState<number | null>(null);
  const headRef = useRef(0);
  // On a phone the wide drawing would shrink its labels until nobody can read them.
  const [phone, setPhone] = useState(false);
  useEffect(() => {
    const query = matchMedia("(max-width: 700px)");
    const update = () => setPhone(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  const small = compact || phone;
  const W = small ? 320 : 960,
    H = small ? (compact ? 170 : 220) : 320;
  const pad = { l: 34, r: small ? 10 : 18, t: 14, b: 24 };

  function seek(i: number) {
    headRef.current = i;
    setHead(i);
  }
  useEffect(() => {
    const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
    seek(still ? last : 0);
    setPlaying(!still);
    setHover(null);
  }, [data, last]);
  useEffect(() => {
    if (!playing) return;
    let frame = 0;
    let previous = performance.now();
    let position = headRef.current;
    const tick = (now: number) => {
      position = Math.min(
        last,
        // The first frame can carry a time from before the click.
        position + (Math.max(0, now - previous) / DURATION) * last,
      );
      previous = now;
      seek(Math.floor(position));
      if (position >= last) setPlaying(false);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, last]);

  // A new window can be shorter than the old one for a single render.
  const at = Math.min(hover ?? head, last);
  const point = data.points[at];
  const pathIndex = point.path;
  useEffect(() => {
    onPath?.(data.paths[pathIndex] ?? []);
    // The callback may change on every render; only the path matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, pathIndex]);

  const scale = useMemo(() => {
    const values = data.points
      .flatMap((p) => [p.hf, p.bare])
      .filter((v): v is number => v !== null);
    const low = Math.min(0.9, Math.floor(Math.min(...values) * 10) / 10);
    const high = Math.min(CEILING, Math.ceil(Math.max(...values) * 10) / 10);
    const t0 = data.points[0].t,
      t1 = data.points[last].t;
    return {
      low,
      high,
      x: (i: number) =>
        pad.l + ((data.points[i].t - t0) / (t1 - t0)) * (W - pad.l - pad.r),
      y: (v: number) =>
        pad.t + ((high - Math.min(v, high)) / (high - low)) * (H - pad.t - pad.b),
    };
    // pad, W and H only depend on compact and phone.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, last, compact, phone]);
  const { x, y, low, high } = scale;

  function line(key: "hf" | "bare", dead: number | null) {
    const end = Math.min(head, last);
    const parts: string[] = [];
    for (let i = 0; i <= end; i++) {
      const v = data.points[i][key];
      if (v === null) break;
      parts.push(`${x(i).toFixed(1)},${y(v).toFixed(1)}`);
    }
    if (dead !== null && end >= dead) parts.push(`${x(dead)},${y(1)}`);
    return parts.join(" ");
  }
  const room = (high - low) / (small ? 3 : 5);
  const stepSize = room > 0.25 ? 0.5 : room > 0.15 ? 0.2 : 0.1;
  const ticks: number[] = [];
  for (let v = Math.ceil(low / stepSize) * stepSize; v <= high + 1e-9; v += stepSize)
    if (Math.abs(v - 1) > 0.04) ticks.push(v);

  const dead = (i: number | null) => i !== null && at >= i;
  const shown = data.events.filter((e) => e.i <= at);
  const latest = shown[shown.length - 1];
  const value = (hf: number | null) => (hf === null ? "Liquidated" : hf >= 99 ? "No debt" : fmt(hf));
  function locate(clientX: number, box: DOMRect) {
    const px = ((clientX - box.left) / box.width) * W;
    let best = 0;
    for (let i = 1; i <= last; i++)
      if (Math.abs(x(i) - px) < Math.abs(x(best) - px)) best = i;
    return Math.min(best, head);
  }

  return (
    <div className={"replay" + (compact ? " compact" : "")}>
      <div className="replay-read">
        <div>
          <small>
            <i className="key-plan" /> With the plan
          </small>
          <b className={dead(data.liquidated_i) ? "is-dead" : ""}>
            {value(point.hf)}
          </b>
        </div>
        <div>
          <small>
            <i className="key-bare" /> Without a plan
          </small>
          <b className={dead(data.bare_liquidated_i) ? "is-dead" : ""}>
            {value(point.bare)}
          </b>
        </div>
        <div className="replay-price">
          <small>{day(point.t, true)} UTC</small>
          <b>${fmt(point.price)}</b>
        </div>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        role="img"
        aria-label={`Health factor during ${data.label}. With the plan: ${data.survived ? "survived" : "liquidated " + data.liquidated_at}. Without a plan: ${data.bare_survived ? "survived" : "liquidated " + data.bare_liquidated_at}.`}
        onPointerMove={(e) =>
          setHover(
            playing
              ? null
              : locate(e.clientX, e.currentTarget.getBoundingClientRect()),
          )
        }
        onPointerLeave={() => setHover(null)}
      >
        {ticks.map((v) => (
          <g key={v}>
            <line className="r-grid" x1={pad.l} x2={W - pad.r} y1={y(v)} y2={y(v)} />
            <text className="r-tick" x={pad.l - 7} y={y(v) + 4} textAnchor="end">
              {v.toFixed(1)}
            </text>
          </g>
        ))}
        <rect
          className="r-danger"
          x={pad.l}
          width={W - pad.l - pad.r}
          y={y(1)}
          height={Math.max(0, y(low) - y(1))}
        />
        <line className="r-limit" x1={pad.l} x2={W - pad.r} y1={y(1)} y2={y(1)} />
        <text className="r-tick strong" x={pad.l - 7} y={y(1) + 4} textAnchor="end">
          1.0
        </text>
        <text className="r-tick" x={pad.l + 6} y={y(1) + 14}>
          Liquidation
        </text>
        {[0, last].map((i) => (
          <text
            key={i}
            className="r-tick"
            x={x(i)}
            y={H - 6}
            textAnchor={i ? "end" : "start"}
          >
            {day(data.points[i].t)}
          </text>
        ))}
        <polyline className="r-bare" points={line("bare", data.bare_liquidated_i)} />
        <polyline className="r-plan" points={line("hf", data.liquidated_i)} />
        {data.events
          .filter((e) => e.i <= head && (e.type === "repay" || e.type === "add"))
          .map((e) => (
            <circle
              key={e.i + e.type}
              className="r-act"
              r={small ? 4 : 5}
              cx={x(e.i)}
              cy={y(Number(e.hf_after))}
            >
              <title>{`${e.time}: ${e.text}, health factor ${e.hf_before} to ${e.hf_after}`}</title>
            </circle>
          ))}
        {[data.bare_liquidated_i, data.liquidated_i].map((i, n) =>
          i !== null && i <= head ? (
            <g key={n} className="r-dead" transform={`translate(${x(i)} ${y(1)})`}>
              <circle r="8" />
              <path d="M-3 -3 L3 3 M3 -3 L-3 3" />
            </g>
          ) : null,
        )}
        {hover !== null && (
          <line className="r-cross" x1={x(at)} x2={x(at)} y1={pad.t} y2={H - pad.b} />
        )}
      </svg>
      <div className="replay-bar">
        <button
          type="button"
          className="replay-play"
          aria-label={playing ? "Pause" : head >= last ? "Replay" : "Play"}
          onClick={() => {
            if (!playing && head >= last) seek(0);
            setHover(null);
            setPlaying(!playing);
          }}
        >
          {playing ? <Pause size={15} /> : head >= last ? <RotateCcw size={15} /> : <Play size={15} />}
        </button>
        <input
          type="range"
          aria-label="Time in the window"
          aria-valuetext={day(point.t, true)}
          min={0}
          max={last}
          value={Math.min(head, last)}
          onChange={(e) => {
            setPlaying(false);
            setHover(null);
            seek(+e.target.value);
          }}
        />
      </div>
      <p className="replay-note">
        {latest
          ? `${latest.time}: ${latest.text}${latest.type === "repay" || latest.type === "add" ? `, HF ${fmt(+latest.hf_before)} → ${fmt(+latest.hf_after)}` : ""}.`
          : "The plan has not acted yet."}
      </p>
    </div>
  );
}
