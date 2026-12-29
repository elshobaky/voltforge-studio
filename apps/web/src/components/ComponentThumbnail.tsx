import React from "react";

interface ComponentThumbnailProps {
  typeId: string;
  subtypeId?: string;
  size?: number;
}

const LED_COLORS: Record<string, { body: string; glow: string }> = {
  red_5mm: { body: "#ef4444", glow: "#fca5a5" },
  green_5mm: { body: "#22c55e", glow: "#86efac" },
  blue_5mm: { body: "#3b82f6", glow: "#93c5fd" },
  amber_5mm: { body: "#f59e0b", glow: "#fde68a" },
  white_5mm: { body: "#e2e8f0", glow: "#ffffff" },
};

/**
 * Crisp realistic vector thumbnails for every component in the library.
 * Dynamically reflects the selected subtype (LED color, capacitor style, resistor body, battery type).
 */
export const ComponentThumbnail: React.FC<ComponentThumbnailProps> = ({
  typeId,
  subtypeId,
  size = 56,
}) => {
  const w = Math.round(size * 1.45);
  const h = size;

  const renderGraphic = () => {
    switch (typeId) {
      case "basic.breadboard":
        return (
          <g>
            <rect x="6" y="7" width="70" height="42" rx="4" fill="#f4f5f0" stroke="#94a3b8" strokeWidth="1.5" />
            <line x1="12" y1="11" x2="70" y2="11" stroke="#ef4444" strokeWidth="1.5" />
            <line x1="12" y1="15" x2="70" y2="15" stroke="#2563eb" strokeWidth="1.5" />
            <line x1="12" y1="41" x2="70" y2="41" stroke="#ef4444" strokeWidth="1.5" />
            <line x1="12" y1="45" x2="70" y2="45" stroke="#2563eb" strokeWidth="1.5" />
            <rect x="10" y="26" width="62" height="4" fill="#cbd5e1" />
            {[14, 22, 30, 38, 46, 54, 62, 68].map((x) => (
              <g key={x} fill="#334155">
                <rect x={x} y="18" width="2.4" height="2.4" rx="0.5" />
                <rect x={x} y="22" width="2.4" height="2.4" rx="0.5" />
                <rect x={x} y="32" width="2.4" height="2.4" rx="0.5" />
                <rect x={x} y="36" width="2.4" height="2.4" rx="0.5" />
              </g>
            ))}
          </g>
        );

      case "passive.resistor": {
        const isMetal = subtypeId === "metal_05w";
        const isCement = subtypeId === "cement_5w";
        return (
          <g>
            <line x1="4" y1="28" x2="78" y2="28" stroke="#94a3b8" strokeWidth="3" strokeLinecap="round" />
            <rect
              x="18"
              y="18"
              width="46"
              height="20"
              rx={isCement ? 3 : 8}
              fill={isCement ? "#f1f5f9" : isMetal ? "#60a5fa" : "#e5c294"}
              stroke="#475569"
              strokeWidth="1.4"
            />
            {!isCement ? (
              <>
                <rect x="26" y="18.5" width="4.5" height="19" fill="#ea580c" />
                <rect x="34" y="18.5" width="4.5" height="19" fill="#ea580c" />
                <rect x="42" y="18.5" width="4.5" height="19" fill="#7c2d12" />
                <rect x="53" y="18.5" width="4" height="19" fill="#d4af37" />
              </>
            ) : (
              <text x="41" y="31" textAnchor="middle" fill="#334155" fontSize="9" fontWeight="700" fontFamily="monospace">
                5W
              </text>
            )}
          </g>
        );
      }

      case "passive.capacitor": {
        if (subtypeId === "electrolytic") {
          return (
            <g>
              <line x1="34" y1="36" x2="34" y2="51" stroke="#94a3b8" strokeWidth="2.6" />
              <line x1="48" y1="36" x2="48" y2="48" stroke="#94a3b8" strokeWidth="2.6" />
              <rect x="24" y="8" width="34" height="30" rx="5" fill="#1d4ed8" stroke="#1e3a8a" strokeWidth="1.4" />
              <rect x="49" y="9" width="8" height="28" rx="2" fill="#cbd5e1" />
              <text x="34" y="27" textAnchor="middle" fill="#ffffff" fontSize="11" fontWeight="700">+</text>
              <text x="53" y="27" textAnchor="middle" fill="#0f172a" fontSize="11" fontWeight="700">-</text>
            </g>
          );
        }
        const fill = subtypeId === "film" ? "#15803d" : "#d97706";
        return (
          <g>
            <line x1="33" y1="34" x2="33" y2="51" stroke="#94a3b8" strokeWidth="2.6" />
            <line x1="49" y1="34" x2="49" y2="51" stroke="#94a3b8" strokeWidth="2.6" />
            <ellipse cx="41" cy="22" rx="16" ry="14" fill={fill} stroke="#0f172a" strokeWidth="1.4" />
            <text x="41" y="25" textAnchor="middle" fill="#fffbeb" fontSize="9" fontWeight="700" fontFamily="monospace">
              104
            </text>
          </g>
        );
      }

      case "passive.inductor":
        return (
          <g>
            <line x1="6" y1="30" x2="18" y2="30" stroke="#94a3b8" strokeWidth="2.8" />
            <line x1="64" y1="30" x2="76" y2="30" stroke="#94a3b8" strokeWidth="2.8" />
            <path
              d="M18,30 A6,9 0 0,1 30,30 A6,9 0 0,1 42,30 A6,9 0 0,1 54,30 A6,9 0 0,1 66,30"
              fill="none"
              stroke="#d97706"
              strokeWidth="4"
              strokeLinecap="round"
            />
          </g>
        );

      case "power.battery_9v": {
        const label =
          subtypeId === "li_ion_18650"
            ? "3.7V"
            : subtypeId === "aa_1v5"
              ? "1.5V"
              : subtypeId === "sla_12v"
                ? "12V"
                : "9V";
        return (
          <g>
            <rect x="31" y="4" width="6" height="6" rx="1" fill="#cbd5e1" />
            <rect x="45" y="4" width="6" height="6" rx="1" fill="#cbd5e1" />
            <rect x="24" y="9" width="34" height="42" rx="4" fill="#111827" stroke="#475569" strokeWidth="1.4" />
            <rect x="24" y="9" width="34" height="14" rx="4" fill="#d97706" />
            <text x="41" y="38" textAnchor="middle" fill="#f8fafc" fontSize="11" fontWeight="700" fontFamily="monospace">
              {label}
            </text>
          </g>
        );
      }

      case "power.bench_psu":
        return (
          <g>
            <rect x="11" y="7" width="60" height="40" rx="5" fill="#1e293b" stroke="#475569" strokeWidth="1.5" />
            <rect x="18" y="13" width="46" height="16" rx="3" fill="#064e3b" />
            <text x="41" y="25" textAnchor="middle" fill="#34d399" fontSize="10.5" fontWeight="700" fontFamily="monospace">
              5.0 V
            </text>
            <circle cx="28" cy="39" r="3.5" fill="#ef4444" />
            <circle cx="54" cy="39" r="3.5" fill="#334155" stroke="#94a3b8" strokeWidth="1" />
          </g>
        );

      case "power.signal_generator":
        return (
          <g>
            <rect x="10" y="7" width="62" height="40" rx="5" fill="#0f172a" stroke="#334155" strokeWidth="1.5" />
            <rect x="16" y="12" width="50" height="20" rx="3" fill="#082f49" />
            <path d="M20,22 Q26,12 32,22 T44,22 T56,22 T63,22" fill="none" stroke="#38bdf8" strokeWidth="2" />
            <circle cx="26" cy="40" r="3.2" fill="#eab308" />
            <circle cx="56" cy="40" r="3.2" fill="#64748b" />
          </g>
        );

      case "power.ground":
        return (
          <g stroke="#94a3b8" strokeWidth="2.8" strokeLinecap="round">
            <line x1="41" y1="8" x2="41" y2="28" />
            <line x1="23" y1="28" x2="59" y2="28" />
            <line x1="29" y1="35" x2="53" y2="35" />
            <line x1="35" y1="42" x2="47" y2="42" />
          </g>
        );

      case "controls.switch":
        return (
          <g>
            <line x1="26" y1="38" x2="26" y2="50" stroke="#94a3b8" strokeWidth="2.5" />
            <line x1="41" y1="38" x2="41" y2="50" stroke="#94a3b8" strokeWidth="2.5" />
            <line x1="56" y1="38" x2="56" y2="50" stroke="#94a3b8" strokeWidth="2.5" />
            <rect x="16" y="15" width="50" height="23" rx="4" fill="#334155" stroke="#64748b" strokeWidth="1.4" />
            <rect x="42" y="19" width="18" height="15" rx="3" fill="#10b981" />
          </g>
        );

      case "controls.push_button":
        return (
          <g>
            <line x1="24" y1="16" x2="14" y2="16" stroke="#94a3b8" strokeWidth="2.5" />
            <line x1="58" y1="16" x2="68" y2="16" stroke="#94a3b8" strokeWidth="2.5" />
            <line x1="24" y1="40" x2="14" y2="40" stroke="#94a3b8" strokeWidth="2.5" />
            <line x1="58" y1="40" x2="68" y2="40" stroke="#94a3b8" strokeWidth="2.5" />
            <rect x="22" y="10" width="38" height="36" rx="5" fill="#cbd5e1" stroke="#475569" strokeWidth="1.5" />
            <circle cx="41" cy="28" r="11" fill="#1e293b" stroke="#64748b" strokeWidth="1.5" />
          </g>
        );

      case "controls.potentiometer":
        return (
          <g>
            <line x1="28" y1="38" x2="28" y2="51" stroke="#94a3b8" strokeWidth="2.4" />
            <line x1="41" y1="38" x2="41" y2="51" stroke="#94a3b8" strokeWidth="2.4" />
            <line x1="54" y1="38" x2="54" y2="51" stroke="#94a3b8" strokeWidth="2.4" />
            <circle cx="41" cy="24" r="17" fill="#1e3a8a" stroke="#60a5fa" strokeWidth="1.6" />
            <circle cx="41" cy="24" r="9" fill="#0f172a" />
            <line x1="41" y1="24" x2="49" y2="15" stroke="#f8fafc" strokeWidth="2.8" strokeLinecap="round" />
          </g>
        );

      case "outputs.led": {
        const col = LED_COLORS[subtypeId ?? "red_5mm"] ?? LED_COLORS.red_5mm;
        return (
          <g>
            <line x1="35" y1="34" x2="35" y2="52" stroke="#94a3b8" strokeWidth="2.5" />
            <line x1="47" y1="34" x2="47" y2="48" stroke="#94a3b8" strokeWidth="2.5" />
            <path d="M28,34 L28,20 A13,13 0 0,1 54,20 L54,34 Z" fill={col.body} stroke="rgba(255,255,255,0.45)" strokeWidth="1.2" />
            <rect x="25" y="32" width="32" height="4" rx="1.5" fill={col.body} />
            <ellipse cx="35" cy="18" rx="3" ry="6" fill={col.glow} opacity="0.6" transform="rotate(-14 35 18)" />
          </g>
        );
      }

      case "outputs.buzzer":
        return (
          <g>
            <circle cx="41" cy="28" r="19" fill="#18181b" stroke="#52525b" strokeWidth="2" />
            <circle cx="41" cy="28" r="6" fill="#3f3f46" />
            <text x="53" y="21" fill="#e2e8f0" fontSize="9" fontWeight="700">+</text>
          </g>
        );

      case "semiconductors.diode":
        return (
          <g>
            <line x1="5" y1="28" x2="77" y2="28" stroke="#94a3b8" strokeWidth="3" strokeLinecap="round" />
            <rect x="20" y="19" width="42" height="18" rx="3" fill="#18181b" stroke="#52525b" strokeWidth="1.2" />
            <rect x="52" y="19.5" width="6" height="17" fill="#cbd5e1" />
          </g>
        );

      case "semiconductors.npn_bjt":
        return (
          <g>
            <line x1="30" y1="34" x2="30" y2="50" stroke="#94a3b8" strokeWidth="2.4" />
            <line x1="41" y1="34" x2="41" y2="50" stroke="#94a3b8" strokeWidth="2.4" />
            <line x1="52" y1="34" x2="52" y2="50" stroke="#94a3b8" strokeWidth="2.4" />
            <path d="M24,34 L24,22 A17,14 0 0,1 58,22 L58,34 Z" fill="#18181b" stroke="#52525b" strokeWidth="1.5" />
            <text x="41" y="27" textAnchor="middle" fill="#cbd5e1" fontSize="8" fontWeight="700" fontFamily="monospace">
              C B E
            </text>
          </g>
        );

      case "ics.opamp_741":
        return (
          <g>
            {[22, 34, 46, 58].map((x) => (
              <g key={x} fill="#94a3b8">
                <rect x={x - 1.5} y="8" width="3" height="7" />
                <rect x={x - 1.5} y="41" width="3" height="7" />
              </g>
            ))}
            <rect x="16" y="14" width="50" height="28" rx="3" fill="#18181b" stroke="#52525b" strokeWidth="1.4" />
            <path d="M16,23 A5,5 0 0,1 16,33" fill="#334155" />
            <text x="43" y="31" textAnchor="middle" fill="#e2e8f0" fontSize="9.5" fontWeight="700" fontFamily="monospace">
              LM741
            </text>
          </g>
        );

      case "mcu.arduino_uno":
        return (
          <g>
            <rect x="13" y="7" width="56" height="42" rx="4" fill="#0e7490" stroke="#22d3ee" strokeWidth="1.3" />
            <rect x="8" y="13" width="12" height="12" rx="1.5" fill="#cbd5e1" />
            <rect x="8" y="34" width="11" height="9" rx="1.5" fill="#1e293b" />
            <rect x="33" y="22" width="24" height="12" rx="1.5" fill="#18181b" />
            <rect x="24" y="9" width="40" height="4" rx="1" fill="#0f172a" />
            <rect x="24" y="43" width="40" height="4" rx="1" fill="#0f172a" />
            <circle cx="57" cy="18" r="2.2" fill="#22c55e" />
            <circle cx="63" cy="18" r="2.2" fill="#facc15" />
            <text x="45" y="30" textAnchor="middle" fill="#94a3b8" fontSize="6.5" fontFamily="monospace">
              UNO R3
            </text>
          </g>
        );

      default:
        return (
          <rect x="16" y="14" width="50" height="28" rx="6" fill="#334155" stroke="#64748b" />
        );
    }
  };

  return (
    <svg
      viewBox="0 0 82 56"
      width={w}
      height={h}
      style={{ display: "block", margin: "0 auto", flexShrink: 0 }}
      aria-hidden="true"
    >
      {renderGraphic()}
    </svg>
  );
};
