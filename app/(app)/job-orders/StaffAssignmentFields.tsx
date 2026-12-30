import { DEPARTMENTS, displayStaffAssignment } from '@/lib/format';

export default function StaffAssignmentFields({
  assignedStaff = {},
  staffOptions,
}: {
  assignedStaff?: Record<string, string>;
  staffOptions: { id: string; full_name: string }[];
}) {
  return (
    <>
      {DEPARTMENTS.map((department) => {
        const current = displayStaffAssignment(assignedStaff[department] || '');
        const currentIsStaff = staffOptions.some((person) => person.full_name === current);

        return (
          <div key={department}>
            <label>Assigned staff: {department}</label>
            <select name={`staff_${department}`} defaultValue={current}>
              <option value="">Unassigned</option>
              {current && !currentIsStaff && (
                <option value={current}>{current} (existing assignment)</option>
              )}
              {staffOptions.map((person) => <option key={person.id} value={person.full_name}>{person.full_name}</option>)}
            </select>
          </div>
        );
      })}
    </>
  );
}
