import React from "react";
import { COMPONENT_MANIFESTS } from "@circuit-sim/component-registry";
import type {
  CircuitProject,
  ComponentInstance,
  ComponentTelemetry,
  Locale,
  SimulationSnapshot,
} from "@circuit-sim/core-schema";

interface InspectorPanelProps {
  project: CircuitProject;
  selectedComponent: ComponentInstance | null;
  telemetry?: ComponentTelemetry;
  snapshot: SimulationSnapshot | null;
  onUpdateParam: (compId: string, key: string, value: number | string | boolean) => void;
  onUpdateSubtype: (compId: string, subtypeId: string) => void;
  onRotate: (compId: string) => void;
  onDuplicate: (compId: string) => void;
  onDelete: (compId: string) => void;
  onAutoFixBurned: (compId: string) => void;
  locale: Locale;
}

export const InspectorPanel: React.FC<InspectorPanelProps> = ({
  project,
  selectedComponent,
  telemetry,
  snapshot,
  onUpdateParam,
  onUpdateSubtype,
  onRotate,
  onDuplicate,
  onDelete,
  onAutoFixBurned,
  locale,
}) => {
  const manifest = selectedComponent ? COMPONENT_MANIFESTS[selectedComponent.typeId] : null;
  const warnings = snapshot?.warnings ?? [];

  return (
    <aside className="vf-inspector" aria-label="Inspector">
      {/* Circuit Diagnostics & Burn Warnings */}
      {warnings.length > 0 && (
        <div className="vf-inspector-section">
          <div className="vf-section-label" style={{ color: "var(--accent-crimson)" }}>
            {locale === "ar" ? "تشخيص الأعطال الحي" : "Live Diagnostics"}
          </div>
          {warnings.map((w, i) => (
            <div key={i} className="vf-warning-banner">
              {w}
            </div>
          ))}
        </div>
      )}

      {!selectedComponent || !manifest ? (
        <div className="vf-inspector-section">
          <div className="vf-section-label">
            {locale === "ar" ? "تفاصيل الدائرة" : "Circuit Overview"}
          </div>
          <h2 style={{ fontSize: 14, fontWeight: 700 }}>{project.meta.title[locale]}</h2>
          <p style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.55 }}>
            {project.meta.description[locale]}
          </p>
          <div className="vf-telemetry-grid">
            <div className="vf-metric-box">
              <div className="vf-metric-label">{locale === "ar" ? "المكونات" : "Components"}</div>
              <div className="vf-metric-val">{Object.keys(project.components).length}</div>
            </div>
            <div className="vf-metric-box">
              <div className="vf-metric-label">{locale === "ar" ? "الأسلاك" : "Wires"}</div>
              <div className="vf-metric-val">{Object.keys(project.wires).length}</div>
            </div>
          </div>
          <p style={{ fontSize: 11.5, color: "var(--text-muted)", lineHeight: 1.5 }}>
            {locale === "ar"
              ? "انقر على أي مكون في لوحة التجارب أو في المخطط الهندسي لتعديل قيمه ومراقبة جهده وتياره وحرارته لحظيًا."
              : "Select any component on the breadboard or schematic to inspect live voltage, current, power, and temperature."}
          </p>
        </div>
      ) : (
        <>
          <div className="vf-inspector-section">
            <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
              <div>
                <div style={{ fontFamily: "var(--font-mono)", fontSize: 11, color: "var(--accent-emerald)" }}>
                  {selectedComponent.designator}
                </div>
                <h2 style={{ fontSize: 14.5, fontWeight: 700 }}>{manifest.labels[locale]}</h2>
              </div>
              {manifest.simulationKind !== "breadboard" && (
                <div style={{ display: "flex", gap: 4 }}>
                  <button className="vf-btn vf-btn-outline" style={{ height: 28, padding: "0 8px", fontSize: 11 }} onClick={() => onRotate(selectedComponent.id)}>
                    90°
                  </button>
                  <button className="vf-btn vf-btn-outline" style={{ height: 28, padding: "0 8px", fontSize: 11 }} onClick={() => onDuplicate(selectedComponent.id)}>
                    {locale === "ar" ? "نسخ" : "Dup"}
                  </button>
                  <button className="vf-btn" style={{ height: 28, padding: "0 8px", fontSize: 11, color: "var(--accent-crimson)" }} onClick={() => onDelete(selectedComponent.id)}>
                    {locale === "ar" ? "حذف" : "Del"}
                  </button>
                </div>
              )}
            </div>
            <p style={{ fontSize: 11.5, color: "var(--text-secondary)", lineHeight: 1.5 }}>
              {manifest.description[locale]}
            </p>
          </div>

          {/* Live Electrical & Thermal Telemetry */}
          {telemetry && (
            <div className="vf-inspector-section">
              <div className="vf-section-label">
                {locale === "ar" ? "القياسات الفيزيائية الحية" : "Live Physics Telemetry"}
              </div>
              <div className="vf-telemetry-grid">
                <div className="vf-metric-box">
                  <div className="vf-metric-label">{locale === "ar" ? "فرق الجهد" : "Voltage Drop"}</div>
                  <div className="vf-metric-val" style={{ color: "var(--accent-cyan)" }}>
                    {telemetry.voltageDrop.toFixed(2)} V
                  </div>
                </div>
                <div className="vf-metric-box">
                  <div className="vf-metric-label">{locale === "ar" ? "شدة التيار" : "Current"}</div>
                  <div className="vf-metric-val" style={{ color: "var(--accent-emerald)" }}>
                    {(telemetry.currentA * 1000).toFixed(2)} mA
                  </div>
                </div>
                <div className="vf-metric-box">
                  <div className="vf-metric-label">{locale === "ar" ? "القدرة المبددة" : "Power"}</div>
                  <div className="vf-metric-val">{(telemetry.powerW * 1000).toFixed(1)} mW</div>
                </div>
                <div className="vf-metric-box">
                  <div className="vf-metric-label">{locale === "ar" ? "الحرارة" : "Temperature"}</div>
                  <div
                    className="vf-metric-val"
                    style={{
                      color: telemetry.burned
                        ? "var(--accent-crimson)"
                        : telemetry.tempC > 75
                          ? "var(--accent-amber)"
                          : "var(--text-primary)",
                    }}
                  >
                    {telemetry.tempC.toFixed(1)} °C
                  </div>
                </div>
              </div>

              <div className="vf-thermal-bar-track">
                <div
                  className="vf-thermal-bar-fill"
                  style={{
                    width: `${Math.min(100, Math.max(4, ((telemetry.tempC - 20) / 160) * 100))}%`,
                    background:
                      telemetry.burned || telemetry.tempC > 110
                        ? "var(--accent-crimson)"
                        : telemetry.tempC > 65
                          ? "var(--accent-amber)"
                          : "var(--accent-emerald)",
                  }}
                />
              </div>

              {telemetry.burned && (
                <button
                  className="vf-btn vf-btn-primary"
                  style={{ width: "100%", height: 30, fontSize: 12 }}
                  onClick={() => onAutoFixBurned(selectedComponent.id)}
                >
                  {locale === "ar" ? "إصلاح ذكي وإعادة الضبط الحراري" : "Smart Fix & Reset Thermal"}
                </button>
              )}
            </div>
          )}

          {/* Subtype & Parameter Controls */}
          <div className="vf-inspector-section">
            <div className="vf-section-label">
              {locale === "ar" ? "الخصائص والقيم" : "Parameters"}
            </div>

            {manifest.subtypes && manifest.subtypes.length > 0 && (
              <div className="vf-field">
                <label style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                  {locale === "ar" ? "النوع / الطراز" : "Subtype"}
                </label>
                <select
                  className="vf-select"
                  value={selectedComponent.subtypeId ?? manifest.defaultSubtypeId ?? manifest.subtypes[0].id}
                  onChange={(e) => onUpdateSubtype(selectedComponent.id, e.target.value)}
                >
                  {manifest.subtypes.map((st) => (
                    <option key={st.id} value={st.id}>
                      {st.label[locale]}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {manifest.paramDescriptors.map((pd) => {
              const val = selectedComponent.params[pd.key];
              if (pd.kind === "boolean") {
                return (
                  <label key={pd.key} className="vf-field-row" style={{ cursor: "pointer" }}>
                    <span>{pd.label[locale]}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(val)}
                      onChange={(e) => onUpdateParam(selectedComponent.id, pd.key, e.target.checked)}
                    />
                  </label>
                );
              }
              if (pd.kind === "select" && pd.options) {
                return (
                  <div key={pd.key} className="vf-field">
                    <label style={{ fontSize: 11.5, color: "var(--text-secondary)" }}>
                      {pd.label[locale]}
                    </label>
                    <select
                      className="vf-select"
                      value={String(val ?? pd.options[0].value)}
                      onChange={(e) => onUpdateParam(selectedComponent.id, pd.key, e.target.value)}
                    >
                      {pd.options.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label[locale]}
                        </option>
                      ))}
                    </select>
                  </div>
                );
              }
              return (
                <div key={pd.key} className="vf-field">
                  <div className="vf-field-row">
                    <span style={{ color: "var(--text-secondary)" }}>{pd.label[locale]}</span>
                    <span style={{ fontFamily: "var(--font-mono)", fontSize: 11 }}>
                      {pd.unit ?? ""}
                    </span>
                  </div>
                  <input
                    className="vf-input"
                    type="number"
                    min={pd.min}
                    max={pd.max}
                    step={pd.step}
                    value={Number(val ?? 0)}
                    onChange={(e) => {
                      const num = parseFloat(e.target.value);
                      if (Number.isFinite(num)) onUpdateParam(selectedComponent.id, pd.key, num);
                    }}
                  />
                  {pd.quickValues && (
                    <div className="vf-chip-row">
                      {pd.quickValues.map((qv) => (
                        <button
                          key={qv.label}
                          className={`vf-chip ${Number(val) === qv.value ? "active" : ""}`}
                          onClick={() => onUpdateParam(selectedComponent.id, pd.key, qv.value)}
                        >
                          {qv.label}
                        </button>
                      ))}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </aside>
  );
};
