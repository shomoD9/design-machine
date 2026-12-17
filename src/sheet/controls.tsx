/*
 * controls.tsx — one control per declared param (piece.json "params"): slider, colour swatches, choice, switch,
 * text. The sheet runtime (runtime.tsx) draws a Tweaks panel under every artefact that declares params.
 *
 * Layout follows the round-five screens: the label in Departure Mono in a fixed column, the control, then the value.
 * Class names are styled by sheet.css inside each artefact's shadow root. src/render/param-value.ts formats
 * the slider labels in both the app and the standalone sheet.
 */

import { useEffect, useRef, useState } from "react";
import type { Param } from "../engine/types";
import { formatValue } from "../render/param-value";

interface CtlProps { p: Param; onValue: (id: string, v: any) => void; disabled?: boolean }

/** The value an option stands for and the words it shows. */
const opt = (o: string | { value: string; label: string }) => (typeof o === "string" ? { value: o, label: o } : o);

export function Control({ p, onValue, disabled }: CtlProps) {
  const v = p.value;
  const label = <span className="ctl-label" title={p.help ?? p.label}>{p.label}</span>;
  if (p.type === "range") {
    const step = p.step ?? ((p.max ?? 1) - (p.min ?? 0) > 10 ? 1 : 0.01);
    return (
      <div className="ctl">
        {label}
        <input type="range" disabled={disabled} min={p.min ?? 0} max={p.max ?? 1} step={step} value={v ?? 0}
          onChange={(e) => onValue(p.id, parseFloat(e.target.value))} />
        <span className="ctl-val">{typeof v === "number" ? formatValue(p, v) : v}</span>
      </div>
    );
  }
  if (p.type === "color") {
    // Swatches from the param's options (the palette the agent chose), plus a picker for any other colour.
    const opts = (p.options ?? []).map(opt);
    return (
      <div className="ctl">
        {label}
        <span className="swatches">
          {opts.map((o) => (
            <button key={o.value} className={"swatch" + (o.value.toLowerCase() === String(v).toLowerCase() ? " on" : "")}
              style={{ background: o.value }} title={o.label} disabled={disabled} onClick={() => onValue(p.id, o.value)} />
          ))}
          <label className={"swatch pick" + (opts.some((o) => o.value.toLowerCase() === String(v).toLowerCase()) ? "" : " on")}
            style={{ background: opts.length ? undefined : v }} title="Any colour">
            <input type="color" disabled={disabled} value={/^#[0-9a-f]{6}$/i.test(v) ? v : "#000000"} onChange={(e) => onValue(p.id, e.target.value)} />
          </label>
        </span>
      </div>
    );
  }
  if (p.type === "select") {
    const opts = (p.options ?? []).map(opt);
    // Up to three choices read as a segmented switch (round five's "Grooved | Smooth"); more become a menu.
    return (
      <div className="ctl">
        {label}
        {opts.length <= 3 ? (
          <span className="seg">
            {opts.map((o) => <button key={o.value} disabled={disabled} className={o.value === v ? "on" : ""} onClick={() => onValue(p.id, o.value)}>{o.label}</button>)}
          </span>
        ) : (
          <select className="field" disabled={disabled} value={v} onChange={(e) => onValue(p.id, e.target.value)}>
            {opts.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </select>
        )}
      </div>
    );
  }
  if (p.type === "toggle") {
    return (
      <div className="ctl">
        {label}
        <span className="grow" />
        <button className={"switch" + (v ? " on" : "")} disabled={disabled} onClick={() => onValue(p.id, !v)} aria-pressed={!!v} />
      </div>
    );
  }
  return <TextControl p={p} onValue={onValue} disabled={disabled} />;
}

/** Text fields re-render a moment after the last key, so typing stays smooth. */
export function TextControl({ p, onValue, disabled }: CtlProps) {
  const [t, setT] = useState(p.value ?? "");
  const timer = useRef<any>();
  useEffect(() => setT(p.value ?? ""), [p.value]);
  return (
    <div className="ctl text">
      <span className="ctl-label" title={p.help ?? p.label}>{p.label}</span>
      <textarea className="field" rows={2} disabled={disabled} value={t}
        onChange={(e) => { setT(e.target.value); clearTimeout(timer.current); const v = e.target.value; timer.current = setTimeout(() => onValue(p.id, v), 300); }} />
    </div>
  );
}
