import type { SimpleTableProps } from "./types";

export function SimpleTable({ headers, rows, emptyLabel = "No items", columnWidths, columnAligns }: SimpleTableProps) {
  const columnCount = Math.max(headers?.length ?? 0, rows[0]?.length ?? 0, 1);
  const widths = Array.from({ length: columnCount }, (_, index) => columnWidths?.[index]);
  const aligns = Array.from({ length: columnCount }, (_, index) => columnAligns?.[index]);

  return (
    <div className="sim-table-shell">
      {headers && headers.length > 0 && (
        <table className="sim-table sim-table--head">
          <colgroup>
            {widths.map((width, index) => (
              <col key={`head-col-${index}`} style={width !== undefined ? { width } : undefined} />
            ))}
          </colgroup>
          <thead>
            <tr>
              {headers.map((header, index) => (
                <th key={`header-${index}`} style={aligns[index] !== undefined ? { textAlign: aligns[index] } : undefined}>
                  {header}
                </th>
              ))}
            </tr>
          </thead>
        </table>
      )}
      <div className="sim-table__body">
        <table className="sim-table sim-table--body">
          <colgroup>
            {widths.map((width, index) => (
              <col key={`body-col-${index}`} style={width !== undefined ? { width } : undefined} />
            ))}
          </colgroup>
          <tbody>
            {rows.length === 0 ? (
              <tr>
                <td colSpan={columnCount} className="sim-table__empty">
                  {emptyLabel}
                </td>
              </tr>
            ) : (
              rows.map((row, rowIndex) => (
                <tr key={`row-${rowIndex}`}>
                  {row.map((cell, cellIndex) => (
                    <td key={`row-${rowIndex}-cell-${cellIndex}`} style={aligns[cellIndex] !== undefined ? { textAlign: aligns[cellIndex] } : undefined}>
                      {cell}
                    </td>
                  ))}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
