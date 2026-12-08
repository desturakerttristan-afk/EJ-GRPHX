import { DEPARTMENTS, displayStaffAssignment } from '@/lib/format';

const STAFF_ROLES = ['Production', 'Cashier', 'Graphic Artist', 'Inventory', 'Manager', 'Admin'];

export default function StaffAssignmentFields({
  assignedStaff = {},
}: {
  assignedStaff?: Record<string, string>;
}) {
  return (
    <>
      {DEPARTMENTS.map((department) => {
        const current = displayStaffAssignment(assignedStaff[department] || '');
        const currentIsRole = STAFF_ROLES.includes(current);

        return (
          <div key={department}>
            <label>Assigned staff: {department}</label>
            <select name={`staff_${department}`} defaultValue={current}>
              <option value="">Unassigned</option>
              {current && !currentIsRole && (
                <option value={current}>{current} (existing assignment)</option>
              )}
              {STAFF_ROLES.map((role) => <option key={role} value={role}>{role}</option>)}
            </select>
          </div>
        );
      })}
    </>
  );
}
