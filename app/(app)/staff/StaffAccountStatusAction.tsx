'use client';

import { setStaffAccountActive } from '../settings/actions';
import SubmitButton from '../../SubmitButton';

export default function StaffAccountStatusAction({
  id,
  fullName,
  active,
}: {
  id: string;
  fullName: string;
  active: boolean;
}) {
  return (
    <form
      action={setStaffAccountActive}
      onSubmit={(event) => {
        if (active && !window.confirm(`Disable ${fullName}'s login? Their profile and transaction history will be kept.`)) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="active" value={String(!active)} />
      <SubmitButton
        className={`btn small ${active ? 'danger' : 'secondary'}`}
        pendingText={active ? 'Disabling…' : 'Reactivating…'}
      >
        {active ? 'Disable' : 'Reactivate'}
      </SubmitButton>
    </form>
  );
}
