'use client';

import { useState } from 'react';

export default function DepartmentDropdown({
  options,
  defaultValue = [],
  disabled = false,
}: {
  options: readonly string[];
  defaultValue?: string[];
  disabled?: boolean;
}) {
  const [selected, setSelected] = useState(() => new Set(defaultValue));
  const summary = selected.size
    ? `${selected.size} department${selected.size === 1 ? '' : 's'} selected`
    : 'Choose department(s)';

  return (
    <details className="department-dropdown">
      <summary aria-disabled={disabled} className={disabled ? 'is-disabled' : undefined}>{summary}</summary>
      <div className="department-dropdown-options">
        {options.map((department) => (
          <label key={department} className="department-dropdown-option">
            <input
              type="checkbox"
              name="departments"
              value={department}
              checked={selected.has(department)}
              disabled={disabled}
              onChange={(event) => setSelected((current) => {
                const next = new Set(current);
                if (event.target.checked) next.add(department);
                else next.delete(department);
                return next;
              })}
            />
            <span>{department}</span>
          </label>
        ))}
      </div>
    </details>
  );
}
