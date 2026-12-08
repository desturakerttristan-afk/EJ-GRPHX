'use client';

import { deleteProductCategory } from './actions';
import SubmitButton from '../../SubmitButton';

export default function DeleteProductCategoryAction({ id, name }: { id: string; name: string }) {
  return (
    <form
      action={deleteProductCategory}
      onSubmit={(event) => {
        if (!window.confirm(`Permanently delete "${name}" and its material recipes? Existing Job Order history will be kept.`)) {
          event.preventDefault();
        }
      }}
    >
      <input type="hidden" name="id" value={id} />
      <SubmitButton className="btn small danger" pendingText="Deleting…">Delete</SubmitButton>
    </form>
  );
}
