/**
 * Whether a form needs its department field: only when there is another department to choose
 * (CMP-37). Pass the department a record is stored in, not the one being chosen in the form, so
 * the field does not disappear while someone is using it.
 */
export const hasDepartmentChoice = (ids: readonly string[], stored = ids[0]) =>
  ids.some((id) => id !== stored);
