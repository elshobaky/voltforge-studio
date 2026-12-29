import React from "react";
import { RotateCw, Trash2, X } from "lucide-react";
import { COMPONENT_MANIFESTS } from "@circuit-sim/component-registry";
import type {
  ComponentInstance,
  ComponentTelemetry,
  Locale,
  WireInstance,
} from "@circuit-sim/core-schema";
import { ComponentThumbnail } from "./ComponentThumbnail";

const WIRE_COLORS = ["#ef4444", "#22c55e", "#eab308", "#38bdf8", "#f97316", "#1e293b"];

interface QuickEditCardProps {
  component: ComponentInstance | null;
  wire: WireInstance | null;
  telemetry?: ComponentTelemetry;
  onUpdateParam: (compId: string, key: string, value: number | string | boolean) => void;
  onUpdateSubtype: (compId: string, subtypeId: string) => void;
  onRotate: (compId: string) => void;
  onDeleteComponent: (compId: string) => void;
  onUpdateWire: (wireId: string, patch: Partial<WireInstance>) => void;
  onDeleteWire: (wireId: string) => void;
  onClose: () => void;
  locale: Locale;
}

/**
 * Tinkercad-style floating quick-edit popover card.
 * Pops up when tapping any component or wire in Select mode so users can
 * immediately tweak resistance, capacitance, LED color, voltage, switch state, or delete.
 */
export const QuickEditCard: React.FC<QuickEditCardProps> = ({
  component,
  wire,
  telemetry,
  onUpdateParam,
  onUpdateSubtype,
  onRotate,
  onDeleteComponent,
  onUpdateWire,
  onDeleteWire,
  onClose,
  locale,
}) => {
  if (wire) {
    return (
      <div className="vf-quick-card" id="quick-edit-card" onPointerDown={(e) => e.stopPropagation()}>
        <div className="vf-quick-head">
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span
              style={{
                width: 14,
                height: 14,
                borderRadius: "50%",
                background: wire.color,
                border: "1.5px solid rgba(255,255,255,0.4)",
              }}
            />
            <strong style={{ fontSize: 12.5 }}>
              {locale === "ar" ? "سلك توصيل" : "Jumper Wire"}
            </strong>
          </div>
          <div style={{ display: "flex", gap: 4 }}>
            <button
              className="vf-btn"
              style={{ height: 26, padding: "0 7px", color: "var(--accent-crimson)" }}
              onClick={() => onDeleteWire(wire.id)}
              title={locale === "ar" ? "حذف السلك" : "Delete wire"}
            >
              <Trash2 size={14} />
              <span>{locale === "ar" ? "حذف" : "Delete"}</span>
            </button>
            <button className="vf-btn" style={{ height: 26, padding: "0 6px" }} onClick={onClose}>
              <X size={14} />
            </button>
          </div>
        </div>

        <div className="vf-quick-body">
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap" }}>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              {WIRE_COLORS.map((c) => (
                <button
                  key={c}
                  onClick={() => onUpdateWire(wire.id, { color: c })}
                  style={{
                    width: 22,
                    height: 22,
                    borderRadius: "50%",
                    background: c,
                    border: wire.color === c ? "2.5px solid #ffffff" : "1px solid rgba(255,255,255,0.25)",
                    cursor: "pointer",
                  }}
                />
              ))}
            </div>
            <button
              className="vf-btn vf-btn-outline"
              style={{ height: 26, fontSize: 11 }}
              onClick={() =>
                onUpdateWire(wire.id, {
                  routingStyle: wire.routingStyle === "orthogonal_90" ? "curved" : "orthogonal_90",
                })
              }
            >
              {wire.routingStyle === "orthogonal_90" ? "90°" : locale === "ar" ? "منحني" : "Curved"}
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!component) return null;
  const manifest = COMPONENT_MANIFESTS[component.typeId];
  if (!manifest || manifest.simulationKind === "breadboard") return null;

  const isLed = manifest.simulationKind === "led";
  const primaryParam = manifest.paramDescriptors[0];

  return (
    <div className="vf-quick-card" id="quick-edit-card" onPointerDown={(e) => e.stopPropagation()}>
      <div className="vf-quick-head">
        <div style={{ display: "flex", alignItems: "center", gap: 8, minWidth: 0 }}>
          <div className="vf-quick-thumb">
            <ComponentThumbnail typeId={component.typeId} subtypeId={component.subtypeId} size={28} />
          </div>
          <div style={{ minWidth: 0 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
              <span style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--accent-emerald)", fontWeight: 700 }}>
                {component.designator}
              </span>
              <strong style={{ fontSize: 12.5, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>
                {manifest.labels[locale]}
              </strong>
            </div>
            {telemetry && (
              <div style={{ fontFamily: "var(--font-mono)", fontSize: 10.5, color: telemetry.burned ? "var(--accent-crimson)" : "var(--text-secondary)" }}>
                {Math.abs(telemetry.voltageDrop).toFixed(2)}V · {(Math.abs(telemetry.currentA) * 1000).toFixed(1)}mA · {telemetry.tempC.toFixed(0)}°C
              </div>
            )}
          </div>
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 3, flexShrink: 0 }}>
          <button
            className="vf-btn vf-btn-outline"
            style={{ height: 28, padding: "0 7px" }}
            onClick={() => onRotate(component.id)}
            title={locale === "ar" ? "تدوير 90°" : "Rotate 90°"}
          >
            <RotateCw size={13} />
          </button>
          <button
            className="vf-btn"
            style={{ height: 28, padding: "0 7px", color: "var(--accent-crimson)" }}
            onClick={() => onDeleteComponent(component.id)}
            title={locale === "ar" ? "حذف" : "Delete"}
          >
            <Trash2 size={14} />
          </button>
          <button className="vf-btn" style={{ height: 28, padding: "0 6px" }} onClick={onClose} title="Close">
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="vf-quick-body">
        {/* Direct LED Color Swatches (Tinkercad-style!) */}
        {isLed && manifest.subtypes && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
              {locale === "ar" ? "لون الليد" : "LED Color"}
            </span>
            <div style={{ display: "flex", gap: 7, alignItems: "center" }}>
              {manifest.subtypes.map((st) => {
                const active = (component.subtypeId ?? manifest.defaultSubtypeId) === st.id;
                return (
                  <button
                    key={st.id}
                    onClick={() => onUpdateSubtype(component.id, st.id)}
                    title={st.label[locale]}
                    style={{
                      width: 24,
                      height: 24,
                      borderRadius: "50%",
                      background: st.color ?? "#ef4444",
                      border: active ? "2.5px solid #ffffff" : "1.5px solid rgba(255,255,255,0.25)",
                      boxShadow: active ? `0 0 0 2px ${st.color ?? "#ef4444"}` : "none",
                      cursor: "pointer",
                    }}
                  />
                );
              })}
            </div>
          </div>
        )}

        {/* Subtype Selector for non-LED components (e.g., Capacitor Ceramic/Electrolytic, Resistor 1/4W/5W, Battery 9V/3.7V/12V) */}
        {!isLed && manifest.subtypes && manifest.subtypes.length > 0 && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
            <span style={{ fontSize: 11.5, color: "var(--text-secondary)", flexShrink: 0 }}>
              {locale === "ar" ? "النوع" : "Type"}
            </span>
            <select
              className="vf-select"
              style={{ flex: 1, height: 28, fontSize: 11.5 }}
              value={component.subtypeId ?? manifest.defaultSubtypeId ?? manifest.subtypes[0].id}
              onChange={(e) => onUpdateSubtype(component.id, e.target.value)}
            >
              {manifest.subtypes.map((st) => (
                <option key={st.id} value={st.id}>
                  {st.label[locale]}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Primary Value Input + Quick-Value Chips (Resistance, Capacitance, Voltage, Switch ON/OFF, Potentiometer slider) */}
        {primaryParam && primaryParam.kind === "boolean" && (
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>
              {primaryParam.label[locale]}
            </span>
            <button
              className={`vf-btn ${component.params[primaryParam.key] ? "vf-btn-primary" : "vf-btn-outline"}`}
              style={{ height: 28, padding: "0 14px", fontSize: 11.5 }}
              onClick={() => onUpdateParam(component.id, primaryParam.key, !Boolean(component.params[primaryParam.key]))}
            >
              {component.params[primaryParam.key]
                ? locale === "ar" ? "مغلق (ON)" : "ON (Closed)"
                : locale === "ar" ? "مفتوح (OFF)" : "OFF (Open)"}
            </button>
          </div>
        )}

        {primaryParam && primaryParam.kind === "number" && (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
              <span style={{ fontSize: 11.5, color: "var(--text-secondary)", flexShrink: 0 }}>
                {primaryParam.label[locale]}
              </span>
              <input
                className="vf-input"
                style={{ height: 28, flex: 1, fontSize: 12 }}
                type="number"
                min={primaryParam.min}
                max={primaryParam.max}
                step={primaryParam.step}
                value={Number(component.params[primaryParam.key] ?? 0)}
                onChange={(e) => {
                  const num = parseFloat(e.target.value);
                  if (Number.isFinite(num)) onUpdateParam(component.id, primaryParam.key, num);
                }}
              />
              {primaryParam.unit && (
                <span style={{ fontFamily: "var(--font-mono)", fontSize: 11.5, color: "var(--text-muted)" }}>
                  {primaryParam.unit}
                </span>
              )}
            </div>
            {primaryParam.quickValues && (
              <div className="vf-chip-row">
                {primaryParam.quickValues.map((qv) => (
                  <button
                    key={qv.label}
                    className={`vf-chip ${Number(component.params[primaryParam.key]) === qv.value ? "active" : ""}`}
                    onClick={() => onUpdateParam(component.id, primaryParam.key, qv.value)}
                  >
                    {qv.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Extra Wiper Slider for Potentiometer */}
        {manifest.simulationKind === "potentiometer" && (
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 11, color: "var(--text-secondary)", flexShrink: 0 }}>
              {locale === "ar" ? "المنزلقة" : "Wiper"} ({Math.round(Number(component.params.wiper ?? 0.5) * 100)}%)
            </span>
            <input
              type="range"
              min={0.01}
              max={0.99}
              step={0.02}
              value={Number(component.params.wiper ?? 0.5)}
              onChange={(e) => onUpdateParam(component.id, "wiper", parseFloat(e.target.value))}
              style={{ flex: 1, accentColor: "var(--accent-emerald)" }}
            />
          </div>
        )}

        {/* Signal Generator Frequency quick chips */}
        {manifest.simulationKind === "signal_generator" && (
          <div className="vf-chip-row">
            {[
              { label: "50Hz", value: 50 },
              { label: "200Hz", value: 200 },
              { label: "1kHz", value: 1000 },
              { label: "5kHz", value: 5000 },
            ].map((qv) => (
              <button
                key={qv.label}
                className={`vf-chip ${Number(component.params.frequency) === qv.value ? "active" : ""}`}
                onClick={() => onUpdateParam(component.id, "frequency", qv.value)}
              >
                {qv.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
