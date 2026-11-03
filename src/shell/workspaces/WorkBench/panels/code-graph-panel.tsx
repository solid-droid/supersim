import { useState } from "react";

export interface CodeGraphPanelProps {
  readonly mode: "code" | "graph";
}

export function CodeGraphPanel({ mode }: CodeGraphPanelProps) {
  const [code, setCode] = useState(
    `// Behavior / Blending Script
export function onUpdate(context, delta) {
  // Custom logic
}
`,
  );

  if (mode === "code") {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
        <div style={{ fontSize: "11px", opacity: 0.7 }}>Script Editor</div>
        <textarea
          rows={6}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          style={{
            width: "100%",
            fontFamily: "monospace",
            fontSize: "12px",
            backgroundColor: "rgba(0, 0, 0, 0.4)",
            color: "#eee",
            border: "1px solid rgba(255, 255, 255, 0.15)",
            borderRadius: "6px",
            padding: "8px",
            resize: "vertical",
          }}
        />
      </div>
    );
  }

  return (
    <div
      style={{
        minHeight: "120px",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        border: "1px dashed rgba(255, 255, 255, 0.2)",
        borderRadius: "6px",
        fontSize: "12px",
        opacity: 0.7,
      }}
    >
      Visual Behavior Graph (Node Canvas)
    </div>
  );
}
